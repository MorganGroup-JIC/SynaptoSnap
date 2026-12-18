/* SynaptoSnap — chromosome tracing: results panel, overlays and manual correction. */
(function () {
  /** Show / hide icons for the eye column (static markup). */
  const EYE_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF_SVG = EYE_SVG.replace('</svg>', '<path d="M3 3l18 18"/></svg>');
  /** Icons for the tracing toolbar (static markup; outline, in the text colour). */
  const svgIcon = (body) => '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  const TOOL_ICON = {
    edit: svgIcon('<path d="M4 20l1.2-4.6L15.6 5a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.6 18.8z"/><path d="M13.8 6.8l3.4 3.4"/>'),
    trace: svgIcon('<path d="M4.5 18.5c2.5-5 5-1 7.5-5.5s4-6.5 7.5-7"/><circle cx="4.5" cy="18.5" r="1.6" fill="currentColor"/><circle cx="12" cy="13" r="1.6" fill="currentColor"/><circle cx="19.5" cy="6" r="1.6" fill="currentColor"/>'),
    erase: svgIcon('<path d="M10 20h10"/><path d="M4.6 14.6l8.8-8.8a2 2 0 0 1 2.8 0l2 2a2 2 0 0 1 0 2.8L10 19H7.4z"/><path d="M8.4 10.8l4.8 4.8"/>'),
    select: svgIcon('<path d="M6 4l12 7.2-5.3 1.4L10 18z"/><path d="M12.7 12.6l4.3 5.4"/>'),
    guide: svgIcon('<path d="M4 17c4-7 9 1 16-9" stroke-width="6" opacity=".28"/><path d="M4 17c4-7 9 1 16-9"/>'),
    paint: svgIcon('<path d="M5.5 11.5l6-6 7 7-6 6a2 2 0 0 1-2.8 0l-4.2-4.2a2 2 0 0 1 0-2.8z"/><path d="M5.5 11.5h13"/><path d="M20 15.5c.9 1.3 1.2 2.2.6 3-.5.7-1.6.6-2-.2-.4-.8 0-1.6 1.4-2.8z" fill="currentColor"/>'),
    route: svgIcon('<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h5.5a3 3 0 0 0 0-6h-1a3 3 0 0 1 0-6H17"/>'),
  };
  /** "chromosome 3", "chromosomes 3 and 5", "chromosomes 2, 3 and 5"; 0 is "the unassigned pieces". */
  const chromList = (ks) => { const all = [...ks], l = all.filter((k) => k > 0).sort((a, b) => a - b), parts = []; if (l.length) parts.push(l.length === 1 ? 'chromosome ' + l[0] : 'chromosomes ' + l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]); if (all.includes(0)) parts.push('the unassigned pieces'); return parts.join(' and '); };
  const css = (rgb) => `rgb(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)})`;
  /**
   * Chromosome k's colour [r, g, b] (0–1) in trace t (the one being edited by default): the one picked for it in the
   * chromosome table (t.colors, saved as the paths' colours in .traces), else the label palette's.
   */
  const chromRGB = (k, t = window.app && window.app.trace) => { const c = t && t.colors && t.colors[k]; return c ? Colormaps.hexToRgb(c) : Colormaps.labelColor(k); };
  const chromColor = (k, t) => (k ? css(chromRGB(k, t || undefined)) : '#9aa0a6');
  /** The two axes (homologues) of chromosome k in two shades of its colour: rail / axis a lighter, b darker. */
  const railRGB = (k, r, t) => { const c = chromRGB(k, t || undefined); return r === 'b' ? c.map((v) => v * 0.68) : c.map((v) => v + (1 - v) * 0.5); };
  const railColor = (k, r, t) => (k ? css(railRGB(k, r, t)) : '#9aa0a6');
  /** A ladder line's rail colours for its +normal and -normal sides ([a, b], or [b, a] where traceAttach flipped it), or null. */
  window.ladderRails = (l) => (l && l.colA ? (l.flip ? [l.colB, l.colA] : [l.colA, l.colB]) : null);
  // unassigned confident tracks: muted, but distinguishable from each other
  const chainColor = (c) => { const k = Colormaps.labelColor(c + 997); return css(k.map((v) => 0.45 + 0.35 * v)); };
  // line widths (px): pieces assigned to a chromosome are drawn thicker than unassigned ones
  const W_CHROM = 3, W_MUTED = 1.3, W_AXIS = 1.8;
  // Zoomed out, trace lines thin with the image: the widths above are at W_REF screen px per µm (a ladder's rails then
  // ~0.09 µm apart, about a synaptonemal complex) and below that every view scales them by its own zoom, down to
  // where the rails are still told apart. Zoomed in they never grow past these widths, so the structure being
  // labelled stays visible between and around the rails. traceScale(px per µm) sets the scale for the view drawing next.
  const W_REF = 60, WS_MIN = 0.45, WS_MAX = 1;
  let WS = 1;
  window.traceScale = function (pxPerUm) { WS = pxPerUm > 0 ? Math.max(WS_MIN, Math.min(WS_MAX, pxPerUm / W_REF)) : 1; return WS; };
  /** The width (px) a line from traceLines is drawn at in the view drawing now: trace lines (l.geo) at its scale. */
  const lineW = (l) => (!l.geo ? l.width : l.halo ? haloW(l.width * WS) : Math.max(0.8, l.width * WS));
  window.traceLineW = lineW;
  // Hiding is view state only (not undone, not exported): t.hidden holds chromosome numbers, 0 = unassigned pieces.
  const isShown = (t, k) => !t.hidden || !t.hidden.has(k || 0);
  // the region a reference trace was made for: the clipping box (App.roiPart / trace.roi) or the whole image
  const roiKeyOf = (r) => (r ? [r.x0, r.y0, r.z0, r.w, r.h, r.d].join(',') : 'all');
  const edgeShown = (t, i) => isShown(t, t.edgeChrom[i]) || (t.edgeChrom2[i] > 0 && isShown(t, t.edgeChrom2[i]));
  /** Chromosomes present at each node, for colouring hand links (null when there are none). */
  function chromsAtNodes(t) {
    if (!t.bridges.some((b) => b.user)) return null;
    const at = new Map();
    const add = (n, c) => { if (!c) return; if (!at.has(n)) at.set(n, new Set()); at.get(n).add(c); };
    t.edges.forEach((e, i) => { for (const c of [t.edgeChrom[i], t.edgeChrom2[i]]) { add(e.a, c); add(e.b, c); } });
    return at;
  }
  /** Chromosomes on the two sides of a bridge; a hand link takes a chromosome present at both of its ends. */
  function bridgeChroms(t, b, atNode) {
    if (b.user && atNode) { const A = atNode.get(b.a), B = atNode.get(b.b); const c = (A && B && [...A].find((x) => B.has(x))) || 0; return [c, c]; }
    return [t.edgeChrom[b.ea] || 0, t.edgeChrom[b.eb] || 0];
  }
  const bridgeShown = (t, ka, kb) => (ka && ka === kb ? isShown(t, ka) : isShown(t, ka) && isShown(t, kb));
  /**
   * Segments of chromosome k in order along it, as pieces (connected parts, longest first), each a list of
   * edge ids walked from an end through its segments and gap bridges. k = 0: unassigned segments, longest first.
   */
  function segmentOrder(t, k) {
    const E = t.edges;
    if (!k) return [E.map((_, i) => i).filter((i) => !t.edgeChrom[i] && !t.edgeChrom2[i]).sort((a, b) => E[b].length - E[a].length)];
    const has = (i) => i >= 0 && (t.edgeChrom[i] === k || t.edgeChrom2[i] === k);
    const es = E.map((_, i) => i).filter(has);
    const touch = new Set();
    for (const i of es) { touch.add(E[i].a); touch.add(E[i].b); }
    const adj = new Map();
    const link = (a, b, e) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push({ to: b, e }); };
    for (const i of es) { link(E[i].a, E[i].b, i); link(E[i].b, E[i].a, i); }
    for (const b of t.bridges) if (b.on !== false && (b.user ? touch.has(b.a) && touch.has(b.b) : has(b.ea) && has(b.eb))) { link(b.a, b.b, -1); link(b.b, b.a, -1); }
    const used = new Set(), seen = new Set(), pieces = [];
    const deg = (n) => adj.get(n).length;
    const starts = [...adj.keys()].sort((a, b) => (deg(a) === 1 ? 0 : 1) - (deg(b) === 1 ? 0 : 1)); // ends first
    for (const s of starts) {
      if (seen.has(s)) continue;
      const piece = [], stack = [s];
      seen.add(s);
      while (stack.length) { // depth-first along unused segments (bridges only to new nodes)
        const n = stack[stack.length - 1];
        const nx = adj.get(n).find((x) => (x.e >= 0 ? !used.has(x.e) : !seen.has(x.to)));
        if (!nx) { stack.pop(); continue; }
        if (nx.e >= 0) { used.add(nx.e); piece.push(nx.e); }
        seen.add(nx.to);
        stack.push(nx.to);
      }
      if (piece.length) pieces.push(piece);
    }
    const len = (p) => p.reduce((s, i) => s + E[i].length, 0);
    return pieces.sort((p, q) => len(q) - len(p));
  }
  /**
   * Chromosome k laid out along its length, for the table's bar: blocks in order from one end, each { syn } (a
   * synapsed stretch, µm, gap links included) or { a, b } (where its two axes are apart, µm each: a bubble between two
   * synapsed stretches, with join: true, or a fork at an end). A chromosome in several pieces gives them one after the other, longest
   * first, with { gap: true } between them. Lengths are counted as in the table (summarize in tracing.js).
   *
   * Synapsed stretches are the connected runs of synapsed segments. Each unpaired axis is followed from where it
   * leaves a stretch to where it ends (another stretch, or a free end); axes joining the same two stretches make one
   * bubble between them, and axes from one stretch to free ends a fork at it. So an inversion loop (arm, loop, arm,
   * the axes crossing over between them) reads synapsed · bubble · synapsed · bubble · synapsed.
   *
   * k can also be a Set of chromosomes: a multivalent (2026-12-17), laid out as one. An axis of one chromosome that
   * goes on as another's rail (a partner switch) then links the two chromosomes' stretches as a bubble does, with one
   * line. Each synapsed block carries its chromosome (k), and each block of unpaired axes a segment of each line
   * (ea / eb, of chromosome ka / kb), for its homologue's colour.
   */
  function chromLayout(t, k) {
    const ks = k instanceof Set ? k : new Set([k]);
    const E = t.edges, axOf = (e) => (e && (e.ax === 'a' || e.ax === 'b') ? e.ax : null);
    const has = (i) => i >= 0 && (ks.has(t.edgeChrom[i]) || ks.has(t.edgeChrom2[i]));
    const kAt = (i) => (ks.has(t.edgeChrom[i]) ? t.edgeChrom[i] : t.edgeChrom2[i]);
    const es = E.map((_, i) => i).filter(has);
    if (!es.length) return [];
    const touch = new Set();
    for (const i of es) { touch.add(E[i].a); touch.add(E[i].b); }
    // the pieces: segments, and gap links (one between two ends of the same unpaired axis counts for that axis)
    const items = es.map((i) => ({ a: E[i].a, b: E[i].b, len: E[i].length, x: axOf(E[i]), i, k: kAt(i) }));
    const kinds = new Map();
    for (const it of items) for (const n of [it.a, it.b]) { if (!kinds.has(n)) kinds.set(n, { s: 0, a: 0, b: 0 }); kinds.get(n)[it.x || 's']++; }
    const axisAt = (n) => { const c = kinds.get(n); return c && !c.s ? (c.a && !c.b ? 'a' : c.b && !c.a ? 'b' : null) : null; };
    for (const br of t.bridges) {
      if (br.on === false || !(br.user ? touch.has(br.a) && touch.has(br.b) : has(br.ea) && has(br.eb))) continue;
      items.push({ a: br.a, b: br.b, len: br.length || 0, x: axisAt(br.a) || axisAt(br.b), k: has(br.ea) ? kAt(br.ea) : [...ks][0] });
    }
    // synapsed stretches: connected runs of synapsed pieces (each in its chromosome's colour)
    const parent = new Map(), find = (n) => { while (parent.get(n) !== n) { parent.set(n, parent.get(parent.get(n))); n = parent.get(n); } return n; };
    const add = (n) => { if (!parent.has(n)) parent.set(n, n); };
    for (const it of items) if (!it.x) { add(it.a); add(it.b); const ra = find(it.a), rb = find(it.b); if (ra !== rb) parent.set(ra, rb); }
    // (synE: a segment of each stretch, for the colours of its two rails: the homologues paired along it)
    const stretchOf = (n) => (parent.has(n) ? find(n) : null), synLen = new Map(), synK = new Map(), synE = new Map();
    for (const it of items) if (!it.x) { const s = find(it.a); synLen.set(s, (synLen.get(s) || 0) + it.len); if (!synK.has(s) && it.i != null) { synK.set(s, it.k); synE.set(s, it.i); } }
    // unpaired axes, followed from a stretch (or a junction of axes, or a free end) to the next such place
    const axAdj = new Map();
    for (const it of items) if (it.x) for (const n of [it.a, it.b]) { if (!axAdj.has(n)) axAdj.set(n, []); axAdj.get(n).push(it); }
    const stop = (n) => stretchOf(n) != null || (axAdj.get(n) || []).length !== 2;
    const used = new Set(), chains = [];
    // a segment of each line (and its chromosome), for colouring it as its homologue
    const mark = (to, from) => { for (const x of ['a', 'b']) if (to['e' + x] == null && from['e' + x] != null) { to['e' + x] = from['e' + x]; to['k' + x] = from['k' + x]; } };
    const follow = (from, it0) => {
      const c = { u: from, a: 0, b: 0 };
      let n = from, it = it0;
      for (;;) {
        used.add(it); c[it.x] += it.len;
        if (it.i != null && c['e' + it.x] == null) { c['e' + it.x] = it.i; c['k' + it.x] = it.k; }
        n = it.a === n ? it.b : it.a;
        if (stop(n)) break;
        const next = axAdj.get(n).find((x) => !used.has(x));
        if (!next) break;
        it = next;
      }
      c.v = n;
      chains.push(c);
    };
    for (const [n, list] of axAdj) if (stop(n)) for (const it of list) if (!used.has(it)) follow(n, it);
    for (const [n, list] of axAdj) for (const it of list) if (!used.has(it)) follow(n, it); // rings of axis alone
    // group them: between two stretches (a bubble), at one stretch (a fork), or at none (axes traced alone)
    // forks: stretch -> the node they leave from -> { a, b } (a stretch can have one at each of its ends)
    const links = new Map(), forks = new Map(), loose = { a: 0, b: 0 };
    for (const c of chains) {
      const su = stretchOf(c.u), sv = stretchOf(c.v);
      if (su != null && sv != null && su !== sv) {
        const fwd = su < sv, key = fwd ? su + '|' + sv : sv + '|' + su;
        if (!links.has(key)) links.set(key, fwd ? { p: su, q: sv, pn: c.u, qn: c.v, a: 0, b: 0 } : { p: sv, q: su, pn: c.v, qn: c.u, a: 0, b: 0 });
        const L = links.get(key); L.a += c.a; L.b += c.b; mark(L, c);
      } else if (su != null || sv != null) {
        const s = su != null ? su : sv, node = su != null ? c.u : c.v;
        if (!forks.has(s)) forks.set(s, new Map());
        const at = forks.get(s);
        if (!at.has(node)) at.set(node, { a: 0, b: 0 });
        const F = at.get(node); F.a += c.a; F.b += c.b; mark(F, c);
      } else { loose.a += c.a; loose.b += c.b; mark(loose, c); }
    }
    // walk the stretches along their links from an end (preferring one without a fork, so a single fork is at the
    // right), depth first, so a branched trace still keeps its parts together
    const adj = new Map([...synLen.keys()].map((s) => [s, []]));
    for (const L of links.values()) { const blk = { a: L.a, b: L.b, join: true }; mark(blk, L); adj.get(L.p).push({ to: L.q, here: L.pn, there: L.qn, blk }); adj.get(L.q).push({ to: L.p, here: L.qn, there: L.pn, blk }); }
    const seen = new Set(), done = new Set(), pieces = [];
    const starts = [...adj.keys()].sort((p, q) => (adj.get(p).length <= 1 ? 0 : 2) + (forks.has(p) ? 1 : 0) - ((adj.get(q).length <= 1 ? 0 : 2) + (forks.has(q) ? 1 : 0)));
    for (const s0 of starts) {
      if (seen.has(s0)) continue;
      const out = [], put = (blk) => { const last = out[out.length - 1]; if (blk.syn != null && last && last.syn != null && last.k === blk.k && last.e === blk.e) last.syn += blk.syn; else out.push(Object.assign({}, blk)); };
      // forks go where they are: at the node the walk came in by, before the stretch; at the far end of the stretch the
      // walk starts from, before it; otherwise after it (a lone stretch with one at each end: one each side)
      const visit = (s, entry) => {
        seen.add(s);
        const linkNodes = new Set(adj.get(s).map((l) => l.here)), before = [], after = [];
        for (const [node, blk] of forks.get(s) || []) {
          if (entry != null ? node === entry : linkNodes.size > 0 && !linkNodes.has(node)) before.push(blk); else after.push(blk);
        }
        if (entry == null && !linkNodes.size && after.length > 1) before.push(after.shift());
        before.forEach(put); put({ syn: synLen.get(s), k: synK.has(s) ? synK.get(s) : [...ks][0], e: synE.get(s) }); after.forEach(put);
        for (const l of adj.get(s)) {
          if (done.has(l.blk)) continue;
          done.add(l.blk); put(l.blk);
          if (!seen.has(l.to)) visit(l.to, l.there);
        }
      };
      visit(s0, null);
      pieces.push(out);
    }
    if (loose.a || loose.b) pieces.push([Object.assign({}, loose)]);
    const size = (p) => p.reduce((s, b) => s + (b.syn != null ? b.syn : Math.max(b.a, b.b)), 0);
    pieces.sort((p, q) => size(q) - size(p));
    return pieces.flatMap((p, i) => (i ? [{ gap: true }, ...p] : p));
  }
  window.traceChromLayout = chromLayout; // (also for checking a trace's layout from the console)
  /**
   * A multivalent's cartoon (2026-12-17, requested: end on end did not show the geometry of a swap): its chromosomes
   * g side by side, one lane each (its two rails, a over b), each laid out along its own length as chromLayout does
   * for one chromosome. An axis that goes on as another chromosome's rail (a partner switch) is not part of its lane:
   * it crosses from the rail it leaves to the rail it joins in the other lane. The lanes' pieces are then placed
   * (shifted, and mirrored where that keeps a crossing from doubling back) so the crossings are as short as their axes,
   * starting from the first chromosome's longest piece; pieces of one lane never overlap. A reciprocal swap of two
   * chromosomes so draws as an X between their lanes.
   * Returns { lanes: g, width (µm), rails: [{ lane, r, x0, x1, e, k }] (synapsed stretches, as two rails),
   * lines: [{ lane, r, x0, x1, e, k }] (unpaired axes within a lane), cross: [{ l0, r0, x0, l1, r1, x1, e, k }] }.
   * e, k: a segment of it and its chromosome, for its homologue's colour. gap: µm between pieces of one lane.
   */
  function laneLayout(t, g, gap = 0) {
    const ks = new Set(g), E = t.edges, laneOf = new Map(g.map((k, i) => [k, i]));
    const has = (i) => i >= 0 && (ks.has(t.edgeChrom[i]) || ks.has(t.edgeChrom2[i]));
    const kAt = (i) => (ks.has(t.edgeChrom[i]) ? t.edgeChrom[i] : t.edgeChrom2[i]);
    const nk = (n, k) => n + '|' + k;
    const items = [], touch = new Set();
    E.forEach((e, i) => { if (has(i)) { items.push({ a: e.a, b: e.b, len: e.length || 0, x: axOf(e), i, k: kAt(i), to: e.to }); touch.add(e.a); touch.add(e.b); } });
    const kinds = new Map();
    for (const it of items) for (const n of [it.a, it.b]) { const q = nk(n, it.k); if (!kinds.has(q)) kinds.set(q, { s: 0, a: 0, b: 0 }); kinds.get(q)[it.x || 's']++; }
    for (const br of t.bridges) {
      if (br.on === false || !(br.user ? touch.has(br.a) && touch.has(br.b) : has(br.ea) && has(br.eb))) continue;
      const k = has(br.ea) ? kAt(br.ea) : g[0];
      const ax = (n) => { const c = kinds.get(nk(n, k)); return c && !c.s ? (c.a && !c.b ? 'a' : c.b && !c.a ? 'b' : null) : null; };
      items.push({ a: br.a, b: br.b, len: br.length || 0, x: ax(br.a) || ax(br.b), k });
    }
    // synapsed stretches, per chromosome: connected runs of its synapsed pieces; their two end nodes
    const up = new Map(), f = (a) => { if (!up.has(a)) up.set(a, a); while (up.get(a) !== a) { up.set(a, up.get(up.get(a))); a = up.get(a); } return a; };
    for (const it of items) if (!it.x) { const ra = f(nk(it.a, it.k)), rb = f(nk(it.b, it.k)); if (ra !== rb) up.set(ra, rb); }
    const St = new Map();
    for (const it of items) {
      if (it.x) continue;
      const r = f(nk(it.a, it.k));
      if (!St.has(r)) St.set(r, { k: it.k, len: 0, deg: new Map(), e: null });
      const s = St.get(r);
      s.len += it.len;
      for (const n of [it.a, it.b]) s.deg.set(n, (s.deg.get(n) || 0) + 1);
      if (s.e == null && it.i != null) s.e = it.i;
    }
    const stAt = new Map(); // node -> stretches there (of any of the chromosomes)
    for (const s of St.values()) {
      const ends = [...s.deg].filter(([, d]) => d === 1).map(([n]) => n), any = [...s.deg.keys()][0];
      s.ends = ends.length >= 2 ? ends.slice(0, 2) : [ends[0] != null ? ends[0] : any, ends[0] != null ? ends[0] : any];
      for (const n of s.deg.keys()) { if (!stAt.has(n)) stAt.set(n, []); stAt.get(n).push(s); }
    }
    const stretchAt = (n, k) => { const l = stAt.get(n); return l ? l.find((s) => s.k === k) || l[0] : null; };
    // unpaired axes, per chromosome, followed from a stretch (or a junction of axes, or a free end) to the next such place
    const axAdj = new Map();
    for (const it of items) if (it.x) for (const n of [it.a, it.b]) { const q = nk(n, it.k); if (!axAdj.has(q)) axAdj.set(q, []); axAdj.get(q).push(it); }
    const stop = (n, k) => stAt.has(n) || (axAdj.get(nk(n, k)) || []).length !== 2;
    const used = new Set(), chains = [];
    const follow = (from, it0) => {
      const c = { k: it0.k, x: it0.x, len: 0, e: it0.i, u: from, ru: it0.to && it0.to.n === from ? it0.to.r : null };
      let n = from, it = it0;
      for (;;) {
        used.add(it); c.len += it.len;
        if (c.e == null && it.i != null) c.e = it.i;
        n = it.a === n ? it.b : it.a;
        if (stop(n, it.k)) { c.rv = it.to && it.to.n === n ? it.to.r : null; break; }
        const next = axAdj.get(nk(n, it.k)).find((y) => !used.has(y));
        if (!next) break;
        it = next;
      }
      c.v = n;
      chains.push(c);
    };
    const nodeOf = (q, it) => (String(it.a) === q.split('|')[0] ? it.a : it.b); // the node a key stands for
    for (const [q, list] of axAdj) { const n = nodeOf(q, list[0]); if (stop(n, list[0].k)) for (const it of list) if (!used.has(it)) follow(n, it); }
    for (const [q, list] of axAdj) for (const it of list) if (!used.has(it)) follow(nodeOf(q, it), it); // rings of axis alone
    // sort them: a link between two stretches of one lane (as a bubble), a crossing between lanes, a fork, or loose
    const links = new Map(), forks = new Map(), crosses = [], loose = new Map(g.map((k) => [k, []]));
    const railAt = (c, s, n) => (s.k === c.k ? c.x : (n === c.u ? c.ru : c.rv) || c.x);
    for (const c of chains) {
      const su = stretchAt(c.u, c.k), sv = stretchAt(c.v, c.k), line = { x: c.x, len: c.len, e: c.e, k: c.k };
      if (su && sv && su !== sv && su.k === sv.k) {
        const key = [su, sv].map((s) => [...St.values()].indexOf(s)).sort((p, q) => p - q).join('|');
        if (!links.has(key)) links.set(key, { p: su, q: sv, pn: c.u, qn: c.v, lines: [] });
        const L = links.get(key);
        L.lines.push(Object.assign({}, line, { x: railAt(c, su, c.u) }));
      } else if (su && sv && su !== sv) crosses.push({ s0: su, n0: c.u, r0: railAt(c, su, c.u), s1: sv, n1: c.v, r1: railAt(c, sv, c.v), len: c.len, e: c.e, k: c.k });
      else if (su || sv) {
        const s = su || sv, n = su ? c.u : c.v;
        if (!forks.has(s)) forks.set(s, new Map());
        const at = forks.get(s);
        if (!at.has(n)) at.set(n, []);
        at.get(n).push(Object.assign({}, line, { x: railAt(c, s, n) }));
      } else loose.get(c.k).push(line);
    }
    // each lane: its stretches in pieces (joined by its own links), each piece walked from an end as chromLayout does
    const pieces = [];
    for (const k of g) {
      const Sk = [...St.values()].filter((s) => s.k === k), seen = new Set(), done = new Set();
      const linksOf = (s) => [...links.values()].filter((L) => L.p === s || L.q === s);
      const linkNodes = (s) => new Set(linksOf(s).map((L) => (L.p === s ? L.pn : L.qn)));
      const order = Sk.slice().sort((p, q) => linkNodes(p).size - linkNodes(q).size || q.len - p.len);
      for (const s0 of order) {
        if (seen.has(s0)) continue;
        const P = { lane: laneOf.get(k), rails: [], lines: [], side: new Map(), x: new Map(), width: 0, len: 0 };
        let cur = 0;
        const region = (ls, join) => { const w = Math.max(0, ...ls.map((l) => l.len)); for (const l of ls) P.lines.push({ r: l.x, x0: cur, x1: cur + (join ? w : l.len), e: l.e, k: l.k }); cur += w; };
        const visit = (s, entry) => {
          seen.add(s);
          const ln = linkNodes(s);
          let left = entry != null && s.ends.includes(entry) ? entry : null;
          if (left == null) left = s.ends.find((n) => !ln.has(n)) != null ? s.ends.find((n) => !ln.has(n)) : s.ends[0];
          const right = s.ends[0] === left ? s.ends[1] : s.ends[0];
          const fk = forks.get(s) || new Map();
          // forks at its left end end at the stretch; the others go on from its right end
          const fl = fk.get(left) || [], fr = [...fk].filter(([n]) => n !== left).flatMap(([, l]) => l);
          if (fl.length) { const w = Math.max(...fl.map((l) => l.len)); for (const l of fl) P.lines.push({ r: l.x, x0: cur + w - l.len, x1: cur + w, e: l.e, k: l.k }); cur += w; }
          for (const r of ['a', 'b']) P.rails.push({ r, x0: cur, x1: cur + s.len, e: s.e, k: s.k });
          P.x.set(left, cur); P.side.set(left, 'L');
          cur += s.len; P.len += s.len;
          P.x.set(right, cur); if (right !== left) P.side.set(right, 'R');
          const next = linksOf(s).filter((L) => !done.has(L));
          if (!next.length && fr.length) region(fr, false);
          next.forEach((L, j) => {
            done.add(L);
            const start = cur;
            region(L.lines, true);
            if (j === 0 && fr.length) { const end = cur; cur = start; region(fr, false); cur = Math.max(cur, end); }
            const far = L.p === s ? L.q : L.p, fn = L.p === s ? L.qn : L.pn;
            if (!seen.has(far)) visit(far, fn);
          });
        };
        visit(s0, null);
        P.width = cur;
        pieces.push(P);
      }
      if (loose.get(k).length) {
        const P = { lane: laneOf.get(k), rails: [], lines: [], side: new Map(), x: new Map(), width: 0, len: 0 };
        for (const l of loose.get(k)) { P.lines.push({ r: l.x, x0: 0, x1: l.len, e: l.e, k: l.k }); P.width = Math.max(P.width, l.len); }
        pieces.push(P);
      }
    }
    // place the pieces: from the first lane's longest, along the crossings (each as long as its axis, leaving a right
    // end rightwards and a left end leftwards; the piece it reaches is mirrored if that end would face the wrong way)
    const pieceOf = (n, lane) => pieces.find((P) => P.lane === lane && P.x.has(n));
    const X = (P, n) => (P.flip ? P.width - P.x.get(n) : P.x.get(n));
    const sideOf = (P, n) => { const s = P.side.get(n) || 'R'; return P.flip ? (s === 'L' ? 'R' : 'L') : s; };
    for (const c of crosses) { c.P0 = pieceOf(c.n0, laneOf.get(c.s0.k)); c.P1 = pieceOf(c.n1, laneOf.get(c.s1.k)); }
    const ready = crosses.filter((c) => c.P0 && c.P1);
    const root = pieces.slice().sort((p, q) => p.lane - q.lane || q.len - p.len)[0];
    if (root) { root.off = 0; root.flip = false; }
    for (let grew = true; grew;) {
      grew = false;
      for (const c of ready) {
        const placed = c.P0.off != null, other = c.P1.off != null;
        if (placed === other) continue;
        const [A, nA, B, nB] = placed ? [c.P0, c.n0, c.P1, c.n1] : [c.P1, c.n1, c.P0, c.n0];
        const sa = sideOf(A, nA), dir = sa === 'R' ? 1 : -1;
        B.flip = false;
        if (sideOf(B, nB) === sa) B.flip = true; // its end must face back towards A
        B.off = A.off + X(A, nA) + dir * c.len - X(B, nB);
        grew = true;
      }
      if (!grew) { const P = pieces.find((q) => q.off == null); if (P) { P.off = 0; P.flip = false; grew = true; } }
    }
    // pieces of one lane side by side, never over each other
    for (let lane = 0; lane < g.length; lane++) {
      const L = pieces.filter((P) => P.lane === lane).sort((p, q) => p.off - q.off);
      for (let j = 1; j < L.length; j++) L[j].off = Math.max(L[j].off, L[j - 1].off + L[j - 1].width + gap);
    }
    const min = Math.min(0, ...pieces.map((P) => P.off));
    for (const P of pieces) P.off -= min;
    const at = (P, x) => P.off + (P.flip ? P.width - x : x);
    const out = { lanes: g, width: Math.max(0, ...pieces.map((P) => P.off + P.width)), rails: [], lines: [], cross: [] };
    for (const P of pieces) {
      for (const q of P.rails) { const a = at(P, q.x0), b = at(P, q.x1); out.rails.push({ lane: P.lane, r: q.r, x0: Math.min(a, b), x1: Math.max(a, b), e: q.e, k: q.k }); }
      for (const q of P.lines) { const a = at(P, q.x0), b = at(P, q.x1); out.lines.push({ lane: P.lane, r: q.r, x0: Math.min(a, b), x1: Math.max(a, b), e: q.e, k: q.k }); }
    }
    for (const c of ready) out.cross.push({ l0: c.P0.lane, r0: c.r0, x0: c.P0.off + X(c.P0, c.n0), l1: c.P1.lane, r1: c.r1, x1: c.P1.off + X(c.P1, c.n1), e: c.e, k: c.k });
    out.width = Math.max(out.width, ...out.cross.map((c) => Math.max(c.x0, c.x1)));
    return out;
  }
  window.traceLaneLayout = laneLayout; // (for checking from the console)
  /** The chromosome a segment counts for when picking whole traces (its first one; 0 = unassigned). */
  const kOf = (t, i) => t.edgeChrom[i] || t.edgeChrom2[i] || 0;
  /**
   * The trace a segment belongs to. For a chromosome: its connected piece (segments and the gap links
   * between them). For an unassigned segment: the unbranched run of unassigned segments through it (it stops
   * at junctions). Hidden segments are left out. Returns { k, edges: Set, bridges: Set, nodes: Set, ends }
   * with ends = its free ends (or, for an unassigned run, where it stops).
   */
  function traceOf(t, e0) {
    const k = kOf(t, e0), E = t.edges;
    const mine = (i) => i >= 0 && i < E.length && edgeShown(t, i) && (k ? t.edgeChrom[i] === k || t.edgeChrom2[i] === k : !t.edgeChrom[i] && !t.edgeChrom2[i]);
    const adj = new Map(), touch = new Set();
    const add = (a, b, e) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push({ to: b, e }); };
    E.forEach((ed, i) => { if (mine(i)) { add(ed.a, ed.b, i); add(ed.b, ed.a, i); touch.add(ed.a); touch.add(ed.b); } });
    t.bridges.forEach((b, bi) => { if (b.on !== false && (b.user ? touch.has(b.a) && touch.has(b.b) : mine(b.ea) && mine(b.eb))) { add(b.a, b.b, -1 - bi); add(b.b, b.a, -1 - bi); } });
    const deg = (n) => (adj.get(n) || []).length;
    const edges = new Set([e0]), bridges = new Set(), nodes = new Set([E[e0].a, E[e0].b]), stack = [E[e0].a, E[e0].b];
    while (stack.length) {
      const n = stack.pop();
      if (!k && deg(n) !== 2) continue; // an unassigned run stops at its ends and at junctions
      for (const x of adj.get(n) || []) {
        if (x.e >= 0) { if (edges.has(x.e)) continue; edges.add(x.e); } else { if (bridges.has(-1 - x.e)) continue; bridges.add(-1 - x.e); }
        if (!nodes.has(x.to)) { nodes.add(x.to); stack.push(x.to); }
      }
    }
    let ends = [...nodes].filter((n) => (k ? deg(n) === 1 : deg(n) !== 2));
    // where the trace splits into its axes (or they pair up again): a place to click and go on from, like an end
    if (k) for (const n of nodes) if (!ends.includes(n) && isFork(t, n, k)) ends.push(n);
    if (!ends.length) ends = [...nodes].filter((n) => deg(n) !== 2);
    if (!ends.length) ends = [E[e0].a, E[e0].b];
    return { k, edges, bridges, nodes, ends };
  }

  // ------------------------------------------------------------------ synapsed stretches and unpaired axes
  // A chromosome's trace is a synaptonemal complex: the two homologous axes (rails a and b) running together.
  // Where they part (asynapsis, a partner switch) the trace splits: its segments from there on carry one axis
  // each (edge.ax = 'a' or 'b'). An axis can pair up again with its partner, or end on another trace's end; on a
  // synapsed end it then continues as one of that trace's rails (edge.to = { n: that node, r: 'a' | 'b' }).
  // Edge objects are replaced, never changed, when any of this changes (undo keeps the old objects).
  const axOf = (e) => (e && (e.ax === 'a' || e.ax === 'b') ? e.ax : null);
  const otherAx = (x) => (x === 'a' ? 'b' : 'a');
  const inK = (t, i, k) => t.edgeChrom[i] === k || t.edgeChrom2[i] === k;
  /** Segments of chromosome k at node n (k = 0: unassigned ones). */
  const kEdgesAt = (t, n, k) => { const out = []; t.edges.forEach((e, i) => { if ((e.a === n || e.b === n) && (k ? inK(t, i, k) : !t.edgeChrom[i] && !t.edgeChrom2[i])) out.push(i); }); return out; };
  /** The axis at end node n of chromosome k's trace: 'a' or 'b' for an unpaired axis, null for a synapsed end. */
  const endAx = (t, n, k) => { if (!(k > 0)) return null; const es = kEdgesAt(t, n, k); return es.length === 1 ? axOf(t.edges[es[0]]) : null; };
  /** Chromosome k's segments at node n by kind: s synapsed, a / b unpaired axes, n all. */
  const kindsAt = (t, n, k) => { const c = { s: 0, a: 0, b: 0, n: 0 }; for (const i of kEdgesAt(t, n, k)) { c[axOf(t.edges[i]) || 's']++; c.n++; } return c; };
  /**
   * The rails of chromosome k's synapsed end at node n that already go on as an unpaired axis: its own axes leaving
   * there (a split, or where they pair up again), and other chromosomes' axes joined there as one of its rails.
   */
  const railsAt = (t, n, k) => {
    const r = new Set();
    t.edges.forEach((e, i) => { const x = axOf(e); if (!x || (e.a !== n && e.b !== n)) return; if (inK(t, i, k)) r.add(x); else if (e.to && e.to.n === n) r.add(e.to.r); });
    return r;
  };
  /**
   * A junction of chromosome k: a synapsed end where at least one rail goes on as an unpaired axis (a split, where
   * the axes pair up again, or where another chromosome's axis joined it). Clickable like an end.
   */
  const isFork = (t, n, k) => { if (!(k > 0)) return false; const c = kindsAt(t, n, k); return c.s === 1 && c.a <= 1 && c.b <= 1 && railsAt(t, n, k).size > 0; };
  /**
   * What a stretch from node n of chromosome k goes on as: { ok, x }.
   * - A synapsed end: as itself (x null); with one rail already going on as an axis (a split, or another chromosome's
   *   axis joined there), as the other rail's axis; with both, not at all (ok false).
   * - An axis end: as that axis; not if it is joined to another trace there.
   * - The middle of a trace: not at all.
   */
  const goOnAt = (t, n, k) => {
    const c = kindsAt(t, n, k);
    if (k > 0 && c.s === 1 && c.a <= 1 && c.b <= 1) {
      const r = railsAt(t, n, k);
      if (!r.size) return c.n === 1 ? { ok: true, x: null } : { ok: false, x: null };
      return r.size === 1 ? { ok: true, x: r.has('a') ? 'b' : 'a' } : { ok: false, x: null };
    }
    if (c.n === 1) {
      if (k > 0 && !c.s && othersAt(t, n, k).size) return { ok: false, x: null }; // an axis that ends on another trace
      return { ok: true, x: c.s ? null : c.a ? 'a' : 'b' };
    }
    return { ok: false, x: null };
  };
  /** The unpaired axes that can be started at node n: [{ k, x }] for each chromosome with a junction there missing one. */
  const startsAt = (t, n) => {
    const ks = new Set();
    t.edges.forEach((e, i) => { if (e.a === n || e.b === n) for (const c of [t.edgeChrom[i], t.edgeChrom2[i]]) if (c > 0) ks.add(c); });
    const out = [];
    for (const k of ks) { if (!isFork(t, n, k)) continue; const g = goOnAt(t, n, k); if (g.ok && g.x) out.push({ k, x: g.x }); }
    return out;
  };
  /** Follow chromosome k's axis x from node n along its segments: { node: where it stops, edges }. */
  function walkAxis(t, k, n, x) {
    const edges = [];
    let cur = n;
    for (let g = 0; g < 100000; g++) {
      const nx = kEdgesAt(t, cur, k).find((i) => axOf(t.edges[i]) === x && !edges.includes(i));
      if (nx == null) break;
      edges.push(nx);
      cur = t.edges[nx].a === cur ? t.edges[nx].b : t.edges[nx].a;
    }
    return { node: cur, edges };
  }
  /** Where the axis x of chromosome k that ends at node n split off (the node where it meets k's synapsed part), or null. */
  function forkOf(t, k, n, x) {
    const w = walkAxis(t, k, n, x);
    return w.edges.length && kEdgesAt(t, w.node, k).some((i) => !axOf(t.edges[i])) ? w.node : null;
  }
  /** The split an axis being traced from node n belongs to: as forkOf, or n itself while nothing is traced on it yet. */
  const tipFork = (t, k, n, x) => { const f = forkOf(t, k, n, x); return f != null ? f : kEdgesAt(t, n, k).some((i) => !axOf(t.edges[i])) ? n : null; };
  /**
   * Whether axis x of chromosome k ending at node n may still be called the other axis: its split's other rail is not
   * taken (its partner from there is not traced, and no other chromosome's axis joined there), or it has no split.
   */
  const canRelabel = (t, k, n, x) => { const f = tipFork(t, k, n, x); return f == null || !railsAt(t, f, k).has(otherAx(x)); };
  /** Loose ends of chromosome k's unpaired axes in trace piece T (from traceOf): nodes where one axis segment ends alone. */
  const looseAxisEnds = (t, T, k) => [...T.nodes].filter((n) => { if (!t.nodes[n]) return false; const es = kEdgesAt(t, n, k); return es.length === 1 && !!axOf(t.edges[es[0]]) && !othersAt(t, n, k).size; });
  /** Call axis x of chromosome k that ends at node n the other axis, back to its split. Edge objects are replaced. */
  function relabelAxis(t, k, n, x) {
    for (const i of walkAxis(t, k, n, x).edges) t.edges[i] = Object.assign({}, t.edges[i], { ax: otherAx(x) });
  }
  /**
   * Swap axes a and b throughout trace piece T (a piece of the same chromosome being joined on, whose letters were
   * picked on their own): its axes' letters, and the rails other chromosomes' axes joined it as. Edge objects are replaced.
   */
  function swapRails(t, T) {
    t.edges.forEach((e, i) => {
      const x = axOf(e);
      if (!x) return;
      if (T.edges.has(i)) t.edges[i] = Object.assign({}, e, { ax: otherAx(x) });
      else if (e.to && T.nodes.has(e.to.n)) t.edges[i] = Object.assign({}, e, { to: { n: e.to.n, r: otherAx(e.to.r) } });
    });
  }
  /** Chromosomes other than k with a segment at node n. */
  const othersAt = (t, n, k) => { const s = new Set(); t.edges.forEach((e, i) => { if (e.a === n || e.b === n) for (const c of [t.edgeChrom[i], t.edgeChrom2[i]]) if (c > 0 && c !== k) s.add(c); }); return s; };
  /**
   * The homologous chromosomes (axes) the trace is made of, followed through splits and joins: each synapsed
   * segment of chromosome k holds rails k·a and k·b; an unpaired segment holds its one axis; at a split rail a
   * continues as axis a (b as b); an axis that ends on another trace's end continues as the rail it was joined to
   * (or as the axis it meets). Returns [{ name, k, syn, un, total, partners: [names], traces: [k…], self }].
   */
  /** Is segment i part of what t.hl highlights: chromosomes ({ k, ks }) or an axis ({ axis: name, edges, unEdges }). */
  const hlHas = (t, i) => {
    const h = t.hl;
    if (!h) return false;
    if (h.edges) return h.edges.has(t.edges[i]);
    return inChroms(h.ks || new Set([h.k]), t.edgeChrom[i], t.edgeChrom2[i]);
  };
  /** Is a segment numbered c1 (and c2, where shared) among chromosomes ks? 0 in ks stands for the unassigned pieces. */
  const inChroms = (ks, c1, c2) => (c1 > 0 && ks.has(c1)) || (c2 > 0 && ks.has(c2)) || (ks.has(0) && !c1 && !c2);
  /** The cheapest assignment for a square cost matrix (rows of numbers): for each row, its column (Hungarian method). */
  function hungarian(cost) {
    const n = cost.length, INF = Infinity;
    const u = new Float64Array(n + 1), v = new Float64Array(n + 1), p = new Int32Array(n + 1), way = new Int32Array(n + 1);
    for (let i = 1; i <= n; i++) {
      p[0] = i;
      let j0 = 0;
      const minv = new Float64Array(n + 1).fill(INF), used = new Uint8Array(n + 1);
      do {
        used[j0] = 1;
        const i0 = p[j0];
        let delta = INF, j1 = 0;
        for (let j = 1; j <= n; j++) {
          if (used[j]) continue;
          const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (let j = 0; j <= n; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
        j0 = j1;
      } while (p[j0] !== 0);
      do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
    }
    const out = new Int32Array(n).fill(-1);
    for (let j = 1; j <= n; j++) if (p[j]) out[p[j] - 1] = j - 1;
    return out;
  }
  /**
   * The label (a chromosome rail: "3a") each homologue goes by, and so its colour (2026-12-17). A homologue can run as
   * several: as 3a along chromosome 3, then as 5b after a partner switch. Two that swap partners both ways (1a going on
   * along chromosome 2, 2a along chromosome 1) each run as 1a somewhere and as 2a somewhere, so neither "the lowest
   * label" nor "where it starts" (it depends on which way an axis was drawn) tells them apart; both rules gave two 1a's.
   *
   * Labels are given out as an assignment between homologues and labels (a bipartite matching): as many homologues
   * as possible get a label of their own, so no two share one wherever the trace allows it, whichever way its axes
   * were drawn. Among those assignments the one kept prefers, for each homologue, (1) a label it has an unpaired axis
   * of: the axis keeps the shade of the rail it was traced from, and a partner switch passes it on to the rail it joins;
   * then (2) the label whose segment came first (lowest segment index: the part traced first keeps its colour).
   * Costs: 10 − preference for a label it runs as, 1000 for none, so the most labels are given out first.
   * A homologue left without one (a chromosome traced in pieces has more homologues than labels) takes its best label
   * anyway: the same shade, named 3a (2).
   * uses: one per segment or gap link of a homologue: { h, nm, k, r, axis: an unpaired segment, i: segment index }.
   * Returns Map h -> { nm, k, r, matched }.
   */
  function homologLabels(H, uses) {
    const row = new Map(H.map((h, j) => [h, j])), col = new Map(), opts = H.map(() => new Map());
    for (const u of uses) {
      if (!u.h || !row.has(u.h)) continue;
      if (!col.has(u.nm)) col.set(u.nm, col.size);
      const m = opts[row.get(u.h)], q = m.get(u.nm) || { nm: u.nm, k: u.k, r: u.r, axis: false, first: Infinity };
      if (u.axis) q.axis = true;
      if (u.i != null && u.i < q.first) q.first = u.i;
      m.set(u.nm, q);
    }
    const pref = (q) => (q.axis ? 2 : 0) + 1 / (1 + (isFinite(q.first) ? q.first : 1e6));
    const names = [...col.keys()], N = Math.max(H.length, names.length), NONE = 1000, cost = [];
    for (let a = 0; a < N; a++) {
      const c = new Float64Array(N).fill(NONE);
      if (a < H.length) for (const [nm, q] of opts[a]) c[col.get(nm)] = 10 - pref(q);
      cost.push(c);
    }
    const as = N ? hungarian(cost) : [], out = new Map();
    H.forEach((h, a) => {
      const j = as[a], mine = j >= 0 && j < names.length && cost[a][j] < NONE;
      const q = mine ? opts[a].get(names[j]) : [...opts[a].values()].sort((p, s) => pref(s) - pref(p))[0];
      if (q) out.set(h, { nm: q.nm, k: q.k, r: q.r, matched: mine });
    });
    return out;
  }
  window.traceHungarian = hungarian; // (for checking from the console)
  function homologs(t) {
    const E = t.edges, items = [];
    const key = (n, k, x) => n + '|' + k + '|' + x;
    const parent = new Map();
    const find = (a) => { if (!parent.has(a)) parent.set(a, a); while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
    const join = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
    // the joins at one place between two keys (an axis going on as another chromosome's rail, or meeting its axis),
    // kept apart for following a homologue point by point (homologPaths)
    const xjoins = [];
    const xjoin = (a, b) => { join(a, b); xjoins.push([a, b]); };
    const chromsOf = (i) => [t.edgeChrom[i], t.edgeChrom2[i]].filter((c, j, a) => c > 0 && a.indexOf(c) === j);
    // Where an axis of chromosome k ends on another chromosome's synapsed end (a partner switch), the chromosome whose
    // rail it goes on as (the lowest, if more), else null. There each axis end is its own: two axes of k with the same
    // letter can both end on one section, each going on as one of its rails, and must not meet each other there. Keyed
    // by (node, chromosome, letter) alone they did (2026-12-17, found by random switch networks with 3–4 chromosomes:
    // two homologues fused into one).
    const ontoMemo = new Map();
    const onto = (n, k) => {
      const m = n + '|' + k;
      if (!ontoMemo.has(m)) {
        let L = null;
        if (!kindsAt(t, n, k).s) L = [...othersAt(t, n, k)].sort((p, q) => p - q).find((M) => { const c = kindsAt(t, n, M); return c.s === 1 && c.a + c.b <= 1; });
        ontoMemo.set(m, L == null ? null : L);
      }
      return ontoMemo.get(m);
    };
    const endKey = (e, i, n, k, r) => (axOf(e) && onto(n, k) != null ? key(n, k, r) + '|e' + i : key(n, k, r));
    const ek = new Map(); // "edge|chromosome|rail" -> the key at the edge's first end (list.at)
    E.forEach((e, i) => {
      const x = axOf(e);
      for (const k of chromsOf(i)) {
        for (const r of x ? [x] : ['a', 'b']) {
          const ka = endKey(e, i, e.a, k, r);
          join(ka, endKey(e, i, e.b, k, r)); ek.set(i + '|' + k + '|' + r, ka);
          items.push({ s: ka, ka, kb: endKey(e, i, e.b, k, r), k, r, len: e.length, syn: !x, i });
        }
      }
    });
    // links (gap bridges, hand links) within a chromosome carry the rails present at both of their ends
    const atNode = chromsAtNodes(t);
    t.bridges.forEach((b) => {
      if (b.on === false) return;
      const [ka, kb] = bridgeChroms(t, b, atNode), k = ka && ka === kb ? ka : 0;
      if (!k) return;
      const xa = endAx(t, b.a, k), xb = endAx(t, b.b, k);
      for (const r of xa || xb ? [xa || xb] : ['a', 'b']) {
        if (parent.has(key(b.a, k, r)) && parent.has(key(b.b, k, r))) { join(key(b.a, k, r), key(b.b, k, r)); items.push({ s: key(b.a, k, r), ka: key(b.a, k, r), kb: key(b.b, k, r), k, r, len: b.length, syn: !(xa || xb), b }); }
      }
    });
    // an axis ending where another chromosome's trace ends
    E.forEach((e, i) => {
      const x = axOf(e), k = t.edgeChrom[i];
      if (!x || !(k > 0)) return;
      for (const n of [e.a, e.b]) {
        if (kindsAt(t, n, k).s) continue; // only where this axis ends on another trace (not where it leaves its own split)
        // On a synapsed end of another chromosome L (or a split of L with one axis untraced, which this axis then is):
        // the rail it was joined as, and nothing else there. Other chromosomes' axes arriving at the same end join its
        // other rail; they do not meet this one (2026-12-17: with axes from chromosomes 1 and 3 both going on as rails of
        // chromosome 2's section, 1a and 3a were also joined to each other, one "homologue" on both rails). Only where
        // no synapsed end is, two loose axis ends of different chromosomes meet each other.
        const L = onto(n, k);
        if (L != null) { const c = kindsAt(t, n, L); xjoin(endKey(e, i, n, k, x), key(n, L, e.to && e.to.n === n ? e.to.r : c.a ? 'b' : 'a')); continue; }
        for (const M of othersAt(t, n, k)) { const y = endAx(t, n, M); if (y) xjoin(key(n, k, x), key(n, M, y)); }
      }
    });
    const comp = new Map();
    for (const it of items) {
      const c = find(it.s);
      if (!comp.has(c)) comp.set(c, { syn: 0, un: 0, ks: new Set(), first: null, partners: new Set(), self: false, edges: new Set(), unEdges: new Set(), links: new Map(), members: new Set(), items: [] });
      const h = comp.get(c);
      h.items.push(it); // each segment or gap link once per rail it runs on as (twice where it is paired with itself)
      if (it.syn) h.syn += it.len; else h.un += it.len;
      // its segments (to highlight the axis), and those it has alone (unpaired: what deleting the axis removes)
      if (it.i != null) { h.edges.add(E[it.i]); if (!it.syn) h.unEdges.add(E[it.i]); }
      if (it.b) h.links.set(it.b, it.syn); // its gap links (synapsed or not), for following it end to end (homologPaths)
      h.ks.add(it.k);
      const nm = it.k + it.r;
      h.members.add(nm); // every chromosome rail it runs as: 3a, and 5b after a partner switch
      if (!h.first || it.k < h.first.k || (it.k === h.first.k && it.r < h.first.r)) h.first = { k: it.k, r: it.r, nm };
    }
    // partners: the other rail of each synapsed segment
    E.forEach((e, i) => {
      if (axOf(e)) return;
      for (const k of chromsOf(i)) {
        const A = find(key(e.a, k, 'a')), B = find(key(e.a, k, 'b'));
        if (A === B) { comp.get(A).self = true; continue; }
        comp.get(A).partners.add(B); comp.get(B).partners.add(A);
      }
    });
    const byMember = (p, q) => parseInt(p, 10) - parseInt(q, 10) || (p < q ? -1 : p > q ? 1 : 0);
    const H = [...comp.values()], pick = homologLabels(H, items.map((it) => ({ h: comp.get(find(it.s)), nm: it.k + it.r, k: it.k, r: it.r, axis: !it.syn && it.i != null, i: it.i })));
    const list = [...comp.entries()].map(([c, h]) => { const q = pick.get(h) || h.first; return { c, name: q.nm, k: q.k, r: q.r, own: !!q.matched, syn: h.syn, un: h.un, total: h.syn + h.un, traces: [...h.ks].sort((p, q) => p - q), partnerIds: [...h.partners], self: h.self, edges: h.edges, unEdges: h.unEdges, links: h.links, items: h.items, members: [...h.members].sort(byMember) }; });
    // a trace in pieces has one axis per piece and rail: 3a, 3a (2)… (the one the label went to first, then longest first)
    const same = new Map();
    for (const x of list) { if (!same.has(x.name)) same.set(x.name, []); same.get(x.name).push(x); }
    for (const g of same.values()) if (g.length > 1) g.sort((p, q) => (q.own ? 1 : 0) - (p.own ? 1 : 0) || q.total - p.total).forEach((x, i) => { if (i) x.name += ` (${i + 1})`; });
    const byC = new Map(list.map((h) => [h.c, h]));
    for (const h of list) h.partners = h.partnerIds.map((c) => byC.get(c).name).sort();
    // A homologue that closes into a loop (2026-12-17, requested): followed rail by rail (as homologPaths), its pieces
    // make a graph with a cycle, as many pieces as places or more. A linear chromosome's axis runs from one end to the
    // other, so this almost always means a wrong join; ring chromosomes are rare aberrations. A branch (three pieces
    // at one place) is not a loop.
    const up = new Map(), lf = (a) => { if (!up.has(a)) up.set(a, a); while (up.get(a) !== a) { up.set(a, up.get(up.get(a))); a = up.get(a); } return a; };
    for (const [p, q] of xjoins) { const rp = lf(p), rq = lf(q); if (rp !== rq) up.set(rp, rq); }
    for (const x of list) { const at = new Set(); for (const it of x.items) { at.add(lf(it.ka)); at.add(lf(it.kb)); } x.loop = x.items.length >= at.size; }
    list.sort((p, q) => p.k - q.k || (p.name < q.name ? -1 : 1));
    /** The homologue running as rail r of chromosome k along segment i, or undefined. */
    list.at = (i, k, r) => { const s = ek.get(i + '|' + k + '|' + r); return s != null ? byC.get(find(s)) : undefined; };
    list.xjoins = xjoins;
    return list;
  }
  /**
   * homologs(t), kept until the trace changes: traceLines asks for it on every frame (homologue colours). Edits
   * replace edge objects, renumber segments or switch gap links, so those are what is compared.
   */
  function homologsNow(t) {
    const c = t._hom, E = t.edges, B = t.bridges;
    if (c && c.E.length === E.length && c.B.length === B.length && E.every((e, i) => c.E[i] === e && c.k1[i] === t.edgeChrom[i] && c.k2[i] === (t.edgeChrom2[i] || 0)) &&
      B.every((b, i) => c.B[i] === b && c.on[i] === (b.on !== false) && c.u[i] === !!b.user)) return c.list;
    t._hom = { E: E.slice(), k1: E.map((_, i) => t.edgeChrom[i]), k2: E.map((_, i) => t.edgeChrom2[i] || 0), B: B.slice(), on: B.map((b) => b.on !== false), u: B.map((b) => !!b.user), list: homologs(t) };
    return t._hom.list;
  }
  /**
   * Multivalents (2026-12-17): chromosomes joined by a homologue that runs on more than one of them (a partner switch,
   * or axes of two chromosomes meeting). Returns Map k -> its multivalent's chromosomes, sorted (only for those in one).
   */
  function multivalents(t) {
    const out = new Map();
    if (!t || !t.edges.length || !t.edges.some(axOf)) return out;
    const up = new Map(), f = (a) => { if (!up.has(a)) up.set(a, a); while (up.get(a) !== a) { up.set(a, up.get(up.get(a))); a = up.get(a); } return a; };
    for (const x of homologsNow(t)) for (const k of x.traces.slice(1)) { const ra = f(x.traces[0]), rb = f(k); if (ra !== rb) up.set(ra, rb); }
    const groups = new Map();
    for (const k of up.keys()) { const r = f(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); }
    for (const g of groups.values()) if (g.length > 1) { g.sort((p, q) => p - q); for (const k of g) out.set(k, g); }
    return out;
  }
  /**
   * A multivalent's status as one trace (as summarize does for one chromosome, in tracing.js): 'ok' when it is one
   * connected piece, unbranched, with ends, and every split has both axes; otherwise what is wrong. A partner switch
   * is a split like any other there: a synapsed end with up to two axes (of either chromosome) going on from it.
   */
  function groupStatus(t, ks) {
    const E = t.edges, has = (i) => ks.has(t.edgeChrom[i]) || ks.has(t.edgeChrom2[i]);
    const deg = new Map(), kinds = new Map(), up = new Map(), touch = new Set();
    const f = (a) => { if (!up.has(a)) up.set(a, a); while (up.get(a) !== a) { up.set(a, up.get(up.get(a))); a = up.get(a); } return a; };
    const add = (a, b, ax) => {
      for (const n of [a, b]) { deg.set(n, (deg.get(n) || 0) + 1); if (!kinds.has(n)) kinds.set(n, { s: 0, x: 0 }); kinds.get(n)[ax ? 'x' : 's']++; }
      const ra = f(a), rb = f(b); if (ra !== rb) up.set(ra, rb);
    };
    E.forEach((e, i) => { if (has(i)) { add(e.a, e.b, !!axOf(e)); touch.add(e.a); touch.add(e.b); } });
    for (const b of t.bridges) {
      if (b.on === false || !(b.user ? touch.has(b.a) && touch.has(b.b) : has(b.ea) && has(b.eb))) continue;
      const ka = kinds.get(b.a), kb = kinds.get(b.b);
      add(b.a, b.b, !!((ka && !ka.s) || (kb && !kb.s)));
    }
    let ends = 0, branch = 0, half = 0;
    const roots = new Set();
    for (const [n, d] of deg) {
      const c = kinds.get(n);
      if (d === 1) ends++;
      if (d >= 3 && !(c.s <= 1 && c.x <= 2)) branch++;
      if (c.s === 1 && c.x === 1 && d === 2) half++;
      roots.add(f(n));
    }
    return roots.size > 1 ? roots.size + ' pieces' : branch ? 'branched' : !ends ? 'loop' : half ? (half > 1 ? half + ' splits with one axis' : 'one axis not traced') : 'ok';
  }
  /**
   * The colour of rail r of chromosome k's segment i: the shade of the homologue it is part of. Each homologue keeps
   * the shade of the first chromosome rail it runs as (3a lighter, 3b darker), so after a partner switch the rail of
   * the other chromosome it goes on as is drawn in its colour: axis 3a going on as rail b of chromosome 5 makes that
   * rail 3a's shade, and chromosome 5's other rail keeps 5a's. A homologue paired with itself somewhere (⚠ in the
   * table) keeps the plain shades, so the two rails stay told apart.
   */
  function homologColor(t, H, i, k, r) {
    const x = H && H.at(i, k, r);
    return x && !x.self ? railColor(x.k, x.r, t) : railColor(k, r, t);
  }
  /**
   * Each homologue end to end, for measuring along it (Save homologues…, the Homologue paths table): its segments and
   * gap links put in order (SNTTraces.trails), synapsed stretches included, so a homologue that splits from its
   * partner and pairs up again (or goes on with another chromosome) is one line. Returns [{ name, k, r, members,
   * color: [r, g, b], parts: [{ pts, syn: per point true on a synapsed stretch, on: per point the chromosome whose
   * trace it is }] }]. A homologue traced in pieces (a gap nobody joined) has several parts.
   *
   * It is followed rail by rail, not segment by segment: each piece is one segment (or gap link) as one rail of one
   * chromosome, its ends the places homologs() keyed it by there, and the joins at one place (an axis going on as a
   * rail) make those the same end. So two axes ending on one section stay apart, and a homologue paired with itself
   * (both rails of one stretch, ⚠ in the table) runs along that stretch twice, once as each rail. (Until 2026-12-17
   * it was followed through the segments' own nodes, which broke such a homologue into parts; found by random
   * switch networks.)
   */
  function homologPaths(t) {
    const H = homologs(t), up = new Map();
    const lf = (a) => { if (!up.has(a)) up.set(a, a); while (up.get(a) !== a) { up.set(a, up.get(up.get(a))); a = up.get(a); } return a; };
    for (const [p, q] of H.xjoins) { const rp = lf(p), rq = lf(q); if (rp !== rq) up.set(rp, rq); }
    return H.map((x) => {
      const items = x.items.map((it) => ({ a: lf(it.ka), b: lf(it.kb), pts: it.b ? [it.b.pa, it.b.pb] : t.edges[it.i].pts, syn: it.syn, on: it.k }));
      const parts = SNTTraces.trails(items, true).map((tr) => {
        const syn = [], on = [];
        tr.seq.forEach(({ it, n }, j) => {
          // the first point of each piece after the first is the node it shares with the one before: a synapsed piece claims it
          for (let m = j ? 1 : 0; m < n; m++) { syn.push(it.syn); on.push(it.on); }
          if (j && it.syn) syn[syn.length - n] = true;
        });
        // gap links take the chromosome of the stretch before them
        for (let m = 0; m < on.length; m++) if (on[m] == null) on[m] = m ? on[m - 1] : x.k;
        return { pts: tr.pts, syn, on };
      });
      return { name: x.name, k: x.k, r: x.r, members: x.members, self: x.self, color: railRGB(x.k, x.r, t), parts };
    }).filter((x) => x.parts.length);
  }
  window.traceHomologPaths = homologPaths;
  /**
   * Homologue x (from homologs list H) end to end, for its row in the table (2026-12-17, requested): its pieces in order
   * (as homologPaths walks them), merged into blocks: { len, syn, e, k, r } with e, k, r a segment it runs on as rail r
   * of chromosome k where synapsed (its partner there is the other rail of that segment). One list per part; a
   * homologue traced in pieces has several.
   */
  function homologStrip(t, x, H) {
    const up = new Map(), lf = (a) => { if (!up.has(a)) up.set(a, a); while (up.get(a) !== a) { up.set(a, up.get(up.get(a))); a = up.get(a); } return a; };
    for (const [p, q] of H.xjoins) { const rp = lf(p), rq = lf(q); if (rp !== rq) up.set(rp, rq); }
    const items = x.items.map((it) => ({ a: lf(it.ka), b: lf(it.kb), pts: it.b ? [it.b.pa, it.b.pb] : t.edges[it.i].pts, src: it }));
    return SNTTraces.trails(items, true).map((tr) => {
      const blocks = [];
      for (const { it: w } of tr.seq) {
        const it = w.src, last = blocks[blocks.length - 1];
        // who it pairs with along a synapsed piece: the other rail of that segment (a gap link goes with the piece before)
        const partner = it.syn && it.i != null ? H.at(it.i, it.k, otherAx(it.r)) : null;
        const key = it.syn ? 'S' + (partner ? partner.c : last && last.syn ? last.key.slice(1) : '?') : 'U';
        if (last && last.key === key) last.len += it.len || 0;
        else blocks.push({ key, len: it.len || 0, syn: it.syn, e: it.syn && it.i != null ? it.i : null, k: it.k, r: it.r, partner: partner ? partner.name : null });
      }
      // read from its own chromosome's end (3a starts on chromosome 3), so the rows of a multivalent compare
      if (blocks.length > 1 && blocks[0].k !== x.k && blocks[blocks.length - 1].k === x.k) blocks.reverse();
      return blocks;
    });
  }
  window.traceHomologs = homologs; // (for checking from the console)
  const MODES = [['trace', 'Trace', 'Click points along a chromosome: the stretch between clicks follows the image (as in Fiji SNT), also over existing traces. Click near a trace\'s end (or Shift+click it anywhere) and then a point to extend it; then another trace\'s end to join them. While drawing or extending, Shift+click goes in a straight line to exactly where you click (where a stretch cannot find its way through the image); near a junction or another trace\'s end it still joins there, in a straight line. A click on a junction (the bar across a ladder\'s end) starts the strand it still lacks. Esc, Enter, a double-click, a right-click or a click on the last point finishes. On the max projection the depth of each click follows the track; a single slice (Max projection off) is a little more accurate.'],
    ['erase', 'Erase', 'Drag over traces to erase the part under the brush; a trace erased in the middle becomes two. Click a trace to erase all of it. The eraser reaches as far as the dashed circle (Eraser radius, or Shift+scroll over a view); on a single slice only traces near the slice are erased. Shift+drag pans; Ctrl+Z restores.'],
    ['select', 'Select', 'Click a segment or gap, then assign it (Assign to, or a number key), mark it synapsed or an axis, or delete it (keys 1–9 assign, 0 unassigns, Delete removes)']];
  // After a separator in the toolbar: Guide always. Paint and Route work on pieces (an automatic trace's confident tracks and the gaps
  // it found, or unassigned pieces), so they show only when the trace has such pieces (or one of them is in use):
  // tracePieces. Link (a straight join between two ends) was dropped on 2026-12-16: Trace's Shift+click draws the same
  // straight stretch, and a link became a plain segment once saved anyway.
  const MORE_MODES = [['guide', 'Guide', 'Drag along the true course of a chromosome in an XY view: it is re-traced from the image inside the band you paint, replaces the active chromosome\'s segments in that band, and joins the pieces at both ends. Start and end on its pieces. On a single slice the new trace stays near the slice (draw a track that dives away on the slice where it continues); on the max projection the depth comes from the image. With Unassign (0) it unassigns everything in the band. Shift+drag (or middle/right drag) pans.'],
    ['paint', 'Paint', 'Click a piece to give the whole of it (an automatic confident track, or an unassigned piece) to the active chromosome (Alt+click = one segment only)'],
    ['route', 'Route', 'Click along a chromosome: the smoothest path through the existing pieces between consecutive clicks is assigned to the active chromosome, across the gaps the automatic tracer found. Where no path exists, the two pieces are linked directly.']];
  /** Has the trace pieces for Paint, Route, Gap on/off and Unassign all: it is automatic, or has unassigned segments or automatic gap bridges? */
  const tracePieces = (t) => (t.mode !== 'manual' && t.mode !== 'imported') || t.edges.some((_, i) => !t.edgeChrom[i] && !t.edgeChrom2[i]) || t.bridges.some((b) => !b.user);

  // ------------------------------------------------------------------ hand-edit geometry
  const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const polyLen = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += d3(p[i], p[i - 1]); return s; };
  const grow = (arr, n) => { const o = new Int32Array(n); if (arr) for (let i = 0; i < Math.min(n, arr.length); i++) o[i] = arr[i]; return o; };
  function newNode(t, p) {
    if (t.nextNode == null) t.nextNode = Object.keys(t.nodes).reduce((m, k) => Math.max(m, +k), -1) + 1;
    const id = t.nextNode++;
    t.nodes[id] = p.slice();
    return id;
  }
  const armOf = (t, e, n) => 2 * e + (t.edges[e].b === n ? 1 : 0);
  /**
   * Split edge i at polyline index j into i (start…j) and a new edge (j…end). Returns the node at the
   * cut (an existing end node if j is at an end) and the new edge's index.
   */
  function splitEdge(app, t, i, j) {
    const e = t.edges[i], P = e.pts;
    if (j <= 0) return { node: e.a, e2: -1 };
    if (j >= P.length - 1) return { node: e.b, e2: -1 };
    const nn = newNode(t, P[j]), E = t.edges.length;
    const p1 = P.slice(0, j + 1), p2 = P.slice(j);
    let v1 = null, v2 = null;
    if (e.vox && e.vox.length) {
      const [W, H] = app.dims, [sx, sy, sz] = app.spacing, WH = W * H, a1 = [], a2 = [];
      // each voxel goes with the half its nearest point is in. The points are put in a grid of 3-voxel cells and only
      // the 27 cells around a voxel are searched: exact whenever the nearest point is within 3 voxels (it almost always
      // is: the voxels lie along the path); otherwise all points are. Searching all points for every voxel made each
      // erase take a quarter of a second on a small crop.
      const cs = [3 * sx, 3 * sy, 3 * sz], reach = Math.min(cs[0], cs[1], cs[2]), grid = new Map();
      const keyOf = (ix, iy, iz) => (iz * 8192 + iy) * 8192 + ix;
      P.forEach((p, k) => { const key = keyOf(Math.floor(p[0] / cs[0]), Math.floor(p[1] / cs[1]), Math.floor(p[2] / cs[2])); const c = grid.get(key); if (c) c.push(k); else grid.set(key, [k]); });
      for (const v of e.vox) {
        const z = (v / WH) | 0, r = v - z * WH, y = (r / W) | 0, x = r - y * W, q = [x * sx, y * sy, z * sz];
        const ix = Math.floor(q[0] / cs[0]), iy = Math.floor(q[1] / cs[1]), iz = Math.floor(q[2] / cs[2]);
        let bi = 0, bd = Infinity;
        for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const c = grid.get(keyOf(ix + dx, iy + dy, iz + dz));
          if (c) for (const k of c) { const d = d3(q, P[k]); if (d < bd || (d === bd && k < bi)) { bd = d; bi = k; } }
        }
        if (bd > reach) { bd = Infinity; for (let k = 0; k < P.length; k++) { const d = d3(q, P[k]); if (d < bd) { bd = d; bi = k; } } }
        (bi <= j ? a1 : a2).push(v);
      }
      v1 = Int32Array.from(a1); v2 = Int32Array.from(a2);
    }
    const f1 = v1 ? v1.length / Math.max(1, e.vox.length) : polyLen(p1) / Math.max(1e-9, polyLen(P));
    // both halves keep what the segment was (an unpaired axis, hand-drawn); a join to another trace stays with the half at that end
    const keep = (end) => Object.assign(axOf(e) ? { ax: e.ax } : {}, e.guided ? { guided: true } : {}, e.to && e.to.n === end ? { to: e.to } : {});
    const e1 = Object.assign({ a: e.a, b: nn, pts: p1, length: polyLen(p1), vox: v1, isum: (e.isum || 0) * f1, icnt: Math.round((e.icnt || 0) * f1) }, keep(e.a));
    const e2 = Object.assign({ a: nn, b: e.b, pts: p2, length: polyLen(p2), vox: v2, isum: (e.isum || 0) * (1 - f1), icnt: (e.icnt || 0) - e1.icnt }, keep(e.b));
    t.edges[i] = e1; t.edges.push(e2);
    t.edgeChrom = grow(t.edgeChrom, E + 1); t.edgeChrom[E] = t.edgeChrom[i];
    t.edgeChrom2 = grow(t.edgeChrom2, E + 1); t.edgeChrom2[E] = t.edgeChrom2[i];
    if (t.edgeChain) { t.edgeChain = grow(t.edgeChain, E + 1); t.edgeChain[E] = t.edgeChain[i]; }
    // whatever was attached at the old far end now belongs to the new edge
    t.bridges = t.bridges.map((b) => {
      let o = b;
      if (b.ea === i && b.a === e.b) o = Object.assign({}, o, { ea: E });
      if (b.eb === i && b.b === e.b) o = Object.assign({}, o, { eb: E });
      return o;
    });
    t.gapCands = (t.gapCands || []).map((g) => (g.x === 2 * i + 1 || g.y === 2 * i + 1
      ? Object.assign({}, g, { x: g.x === 2 * i + 1 ? 2 * E + 1 : g.x, y: g.y === 2 * i + 1 ? 2 * E + 1 : g.y }) : g));
    return { node: nn, e2: E };
  }
  /** Add (or switch on) a hand-drawn link between two nodes; also usable by Route afterwards. */
  function addUserLink(t, na, nb) {
    const have = t.bridges.find((b) => (b.a === na && b.b === nb) || (b.a === nb && b.b === na));
    if (have) { have.on = true; return have; }
    const incident = (n) => t.edges.map((_, i) => i).filter((i) => t.edges[i].a === n || t.edges[i].b === n);
    const ia = incident(na), ib = incident(nb), k = t.active;
    const pick = (list) => list.find((i) => k && (t.edgeChrom[i] === k || t.edgeChrom2[i] === k)) ?? list[0];
    const pa = t.nodes[na], pb = t.nodes[nb], d = d3(pa, pb);
    const br = { a: na, b: nb, pa, pb, length: d, ea: pick(ia), eb: pick(ib), on: true, manual: true, user: true };
    t.bridges.push(br);
    t.gapCands = t.gapCands || [];
    for (const x of ia) for (const y of ib) t.gapCands.push({ a: na, b: nb, pa, pb, d, cost: 0, x: armOf(t, x, na), y: armOf(t, y, nb), user: true });
    return br;
  }
  /**
   * Delete segments (edge indices) and links (bridge indices) from the trace altogether. Indices are
   * compacted everywhere they are used; links left without a segment at either end go too.
   * Nodes are kept (unused ones are harmless). Undo restores from a snapshot.
   */
  function deleteItems(t, dropE, dropB = new Set()) {
    const E = t.edges.length, map = new Int32Array(E).fill(-1);
    let n = 0;
    for (let i = 0; i < E; i++) if (!dropE.has(i)) map[i] = n++;
    const keep = (arr) => { if (!arr) return arr; const o = new Int32Array(n); for (let i = 0; i < E; i++) if (map[i] >= 0) o[map[i]] = arr[i]; return o; };
    const edges = t.edges.filter((_, i) => map[i] >= 0);
    const incident = new Map();
    edges.forEach((e, i) => { for (const nd of [e.a, e.b]) { if (!incident.has(nd)) incident.set(nd, []); incident.get(nd).push(i); } });
    const mapped = (i) => (i != null && i >= 0 && i < E ? map[i] : -1);
    const bridges = [];
    t.bridges.forEach((b, bi) => {
      if (dropB.has(bi)) return;
      let ea = mapped(b.ea), eb = mapped(b.eb);
      if (b.user) { // hand links join nodes: keep them while both nodes still have a segment
        const ia = incident.get(b.a), ib = incident.get(b.b);
        if (!ia || !ib) return;
        if (!ia.includes(ea)) ea = ia[0];
        if (!ib.includes(eb)) eb = ib[0];
      } else if (ea < 0 || eb < 0) return;
      bridges.push(ea === b.ea && eb === b.eb ? b : Object.assign({}, b, { ea, eb }));
    });
    const arm = (x) => { const m = mapped(x >> 1); return m >= 0 ? 2 * m + (x & 1) : -1; };
    const gaps = [];
    for (const g of t.gapCands || []) { const x = arm(g.x), y = arm(g.y); if (x >= 0 && y >= 0) gaps.push(x === g.x && y === g.y ? g : Object.assign({}, g, { x, y })); }
    t.edges = edges; t.edgeChrom = keep(t.edgeChrom); t.edgeChrom2 = keep(t.edgeChrom2);
    if (t.edgeChain) t.edgeChain = keep(t.edgeChain);
    t.bridges = bridges; t.gapCands = gaps;
    t.sel = null; t.anchor = null; t.linkFrom = null; t.tip = null;
  }
  let tipSid = 0; // numbers each trace drawn with the Trace tool, so undo never resumes a finished one
  /** Colours of suggestions 1, 2, 3 (dashed lines with numbered ends). */
  const SUGGEST_COLORS = ['#ffd84d', '#4dd2ff', '#ff7ad9'];
  /** A numbered marker (suggestion end) on a 2D canvas. */
  window.drawNumberBadge = function (ctx, x, y, color, label, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha; ctx.setLineDash([]);
    ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.2832); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#000'; ctx.font = '700 11px Lato, Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 0.5);
    ctx.restore();
  };
  /** Half the width of a ladder drawn for a line of width w (px): where its rails are. */
  const ladderGap = (w) => Math.max(2, 0.9 * w);
  /** The rails' width for a ladder of line width w (px), and the full width across it (the white behind a selection). */
  const railW = (w) => Math.max(0.9, 0.45 * w);
  const haloW = (w) => 2 * ladderGap(w) + railW(w);
  /**
   * A stretch of a synapsed trace (screen points P, in order) drawn as a ladder: the two axes as rails either side of
   * the centre line, with rungs across every few pixels. Two paths for the whole stretch (drawing each tiny segment
   * on its own made erasing slow on real traces). s0: screen distance along the line at P[0], so rungs stay evenly
   * spaced from stretch to stretch. w: the width the trace would have as a single line.
   */
  /**
   * Direction (unit [dx, dy], along the line) of screen polyline P at its start (atEnd false) or its end, over its
   * first / last ~5 px. The ladder's end and the axes joining it there use the same, so they meet exactly. Null if none.
   */
  const endDir = (P, atEnd) => {
    const n = P.length, o = P[atEnd ? n - 1 : 0];
    if (!o) return null;
    let q = null;
    for (let k = 1; k < n; k++) { const p = P[atEnd ? n - 1 - k : k]; if (!p) break; q = p; if (Math.hypot(p[0] - o[0], p[1] - o[1]) >= 5) break; }
    if (!q) return null;
    const dx = atEnd ? o[0] - q[0] : q[0] - o[0], dy = atEnd ? o[1] - q[1] : q[1] - o[1], L = Math.hypot(dx, dy);
    return L > 1e-9 ? [dx / L, dy / L] : null;
  };
  /**
   * An unpaired axis joining a ladder starts on one of its rails (offset l.o0 / l.o1 at its first / last point, set by
   * traceAttach) and eases onto its own course over the first D screen px. S: the line's screen points (null where
   * not drawn), changed in place.
   */
  const TAPER_PX = 24;
  /**
   * The line's points (µm) with extra points in its first / last TAPER_PX screen px wherever it has an offset there
   * (l.o0 / l.o1), at most 2 px apart on screen, so traceTaper can ease the line off the rail smoothly even when zoomed
   * in far (trace points can then be 20 px apart). proj: µm point -> screen [x, y] or null.
   */
  window.traceDensify = function (l, proj) {
    let P = l.pts;
    if (!l.o0 && !l.o1) return P;
    const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    const dense = (Q) => { // densify Q from its start
      const out = [Q[0]];
      let acc = 0, prev = proj(Q[0]);
      for (let i = 1; i < Q.length; i++) {
        const s = proj(Q[i]);
        if (acc < TAPER_PX && prev && s) {
          const L = Math.hypot(s[0] - prev[0], s[1] - prev[1]), k = Math.min(64, Math.ceil(L / 2));
          for (let j = 1; j < k; j++) out.push(lerp(Q[i - 1], Q[i], j / k));
          acc += L;
        }
        out.push(Q[i]); prev = s;
        if (acc >= TAPER_PX) { for (let j = i + 1; j < Q.length; j++) out.push(Q[j]); break; }
      }
      return out;
    };
    if (l.o0) P = dense(P);
    if (l.o1) P = dense(P.slice().reverse()).reverse();
    return P;
  };
  window.traceTaper = function (S, l, D = TAPER_PX) {
    for (const [o, fromEnd] of [[l.o0, false], [l.o1, true]]) {
      if (!o) continue;
      const n = S.length;
      let acc = 0, prev = null;
      for (let k = 0; k < n; k++) {
        const i = fromEnd ? n - 1 - k : k, s = S[i];
        if (!s) break;
        if (prev) acc += Math.hypot(s[0] - prev[0], s[1] - prev[1]);
        if (acc >= D) break;
        const u = acc / D, w = 1 - u * u * (3 - 2 * u);
        prev = s;
        S[i] = [s[0] + o[0] * w, s[1] + o[1] * w];
      }
    }
  };
  // side: per point of P, where rail a is, as a fraction of the gap along the +normal (rail b opposite; a ladder seen
  // as a ribbon in 3D, traceRibbon), or null: rails[0] all along the +normal side.
  // geo: { at: per point of P, its distance along the chromosome (µm), scale: screen px per µm } puts the rungs at fixed
  // places along the chromosome, about as far apart as without it at this zoom (rounded to a power of two µm, so a
  // zoom only adds or drops every other one); 3D passes it, so turning the view does not move them along. Without it
  // they go every `step` screen px from s0 (slice views, where only zoom and pan change and screen px are µm).
  window.strokeLadder = function (ctx, P, s0, w, g = ladderGap(w), rails = null, side = null, geo = null) {
    const n = P.length;
    if (n < 2) return;
    const lw = ctx.lineWidth, step = Math.max(3, 1.85 * g), col = ctx.strokeStyle; // rungs spaced with the rails (5 px at 2.7)
    // the rails: offset along the normal at each point (the mean direction of the segments either side)
    const nx = new Float64Array(n), ny = new Float64Array(n);
    let px = 0, py = 0;
    for (let i = 0; i < n; i++) {
      const a = P[i > 0 ? i - 1 : 0], b = P[i < n - 1 ? i + 1 : n - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      if (L > 1e-9) { px = -dy / L; py = dx / L; }
      nx[i] = px * g; ny[i] = py * g;
    }
    const f0 = nx.findIndex((v, i) => v || ny[i]); // repeated points at the start: the first direction there is
    for (let i = 0; i < f0; i++) { nx[i] = nx[f0]; ny[i] = ny[f0]; }
    // the two ends: across the line's direction over its first / last few px (as traceAttach, so axes meet the rails)
    for (const [i, d] of [[0, endDir(P, false)], [n - 1, endDir(P, true)]]) if (d) { nx[i] = -d[1] * g; ny[i] = d[0] * g; }
    // the rails: the chromosome's two axes, each in its own shade (rails: [+normal side, -normal side]) or both in one colour
    ctx.lineWidth = railW(w);
    ctx.beginPath();
    [1, -1].forEach((sg, r) => {
      if (rails && r) { ctx.stroke(); ctx.beginPath(); }
      if (rails) ctx.strokeStyle = rails[r];
      for (let i = 0; i < n; i++) { const k = side ? sg * side[i] : sg, x = P[i][0] + k * nx[i], y = P[i][1] + k * ny[i]; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    });
    ctx.stroke();
    ctx.strokeStyle = col;
    // the rungs (the central element) in the chromosome's own colour
    ctx.lineWidth = Math.max(0.7, 0.3 * w);
    ctx.beginPath();
    const rung = (a, dx, dy, L, i, f) => { // across the rails, at fraction f of the step from P[i - 1]
      const k = side ? Math.abs(side[i - 1] + side[i]) / 2 : 1, ux = (-dy / L) * g * k, uy = (dx / L) * g * k, x = a[0] + dx * f, y = a[1] + dy * f;
      ctx.moveTo(x + ux, y + uy); ctx.lineTo(x - ux, y - uy);
    };
    if (geo && geo.at && geo.scale > 0) {
      const u = 2 ** Math.round(Math.log2(step / geo.scale)); // µm between rungs
      for (let i = 1; i < n; i++) {
        const a = P[i - 1], b = P[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), g0 = geo.at[i - 1], g1 = geo.at[i];
        if (L > 1e-9 && g1 > g0) for (let m = Math.ceil(g0 / u) * u; m < g1; m += u) rung(a, dx, dy, L, i, (m - g0) / (g1 - g0));
      }
    } else {
      let acc = s0, next = Math.ceil(s0 / step) * step;
      for (let i = 1; i < n; i++) {
        const a = P[i - 1], b = P[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
        if (L > 1e-9) for (; next < acc + L; next += step) rung(a, dx, dy, L, i, (next - acc) / L);
        acc += L;
      }
    }
    ctx.stroke();
    ctx.lineWidth = lw;
  };
  /**
   * Where unpaired axes meet a synapsed end (a split, where they pair up again, a partner switch), each axis is drawn
   * from one side of the ladder: the one heading most to one side from that side, the other from the other side.
   * junctions: from traceLines ({ p: the node, ref: a point a little way along the synapsed segment, members: [{ L:
   * the axis's line, end: 0 | 1, ref: a point a little way along it }] }); proj: µm point -> screen [x, y] (or null).
   * Sets L.o0 / L.o1: the screen offset of the line's first / last point.
   * sideProj (traceSideProj): where the ladders' sides (L.flip) are decided, if not in proj. They are decided there
   * first and kept here; only the axes' offsets and the bars are worked out in proj.
   */
  window.traceAttach = function (junctions, proj, sideProj = null) {
    const keep = !!sideProj && sideProj !== proj;
    if (keep) window.traceAttach(junctions, sideProj);
    const done = [], chains = new Set();
    for (const J of junctions || []) { const c = J.scL.chain; if (c) { c.vote = 0; chains.add(c); } else J.scL._vote = 0; }
    for (const J of junctions || []) {
      // the ladder's end there, projected as it is drawn: its direction over the last few px and its rail spacing
      const pts = J.scL.pts, cnt = Math.min(pts.length, 60);
      const S = J.scEnd ? pts.slice(pts.length - cnt).map(proj) : pts.slice(0, cnt).map(proj);
      const P = S[J.scEnd ? S.length - 1 : 0], d = endDir(S, !!J.scEnd), g = ladderGap(lineW(J.scL));
      if (!P || !d) continue;
      const nx = -d[1], ny = d[0]; // across the ladder at its end (as strokeLadder)
      const fx = J.scEnd ? d[0] : -d[0], fy = J.scEnd ? d[1] : -d[1]; // out of the ladder, past its end
      // which way each axis heads over its first ~12 screen px, as an angle from straight on (+ towards the +n rail)
      const m = J.members.map((x) => {
        const q = x.L.pts, c = Math.min(q.length, 80), Q = (x.end ? q.slice(q.length - c).reverse() : q.slice(0, c)).map(proj);
        let A = null;
        for (const s of Q) { if (!s) break; A = s; if (Math.hypot(s[0] - P[0], s[1] - P[1]) >= 12) break; }
        if (!A || Math.hypot(A[0] - P[0], A[1] - P[1]) < 1e-6) A = proj(x.ref);
        const vx = A ? A[0] - P[0] : 0, vy = A ? A[1] - P[1] : 0;
        return { x, s: Math.atan2(vx * nx + vy * ny, vx * fx + vy * fy) };
      }).sort((p, q) => q.s - p.s);
      // the side each heads to: one axis, the rail on that side; two, the one turning more to the +n side takes that rail
      // Each axis votes for rail a on the +n side or not, by the side it heads to itself, in the walk's direction along
      // its stretch (kept for traceRailLetter). The ranking (geo) only places axes without a letter; with two axes
      // heading the same way it would turn the first one's vote round, and the ladder's colours with it.
      m.forEach((y, i) => {
        y.geo = m.length === 1 ? (y.s >= 0 ? 1 : -1) : i === 0 ? 1 : i === m.length - 1 ? -1 : 0;
        const hd = y.s >= 0 ? 1 : -1;
        y.x.geo = hd; y.x.contrib = 0;
        if (!y.x.r) return;
        y.x.contrib = (y.x.r === 'a' ? hd : -hd) * (J.scL.rev ? -1 : 1);
        if (J.scL.chain) J.scL.chain.vote += y.x.contrib; else J.scL._vote += y.x.contrib;
      });
      done.push({ J, m, nx, ny, g, P });
    }
    // Each rail is one homologue (rail a lighter, b darker), so an axis leaves from its own rail. A synapsed stretch's
    // rail a is drawn on the side most of the axes at its ends head to, all along it (its ends can disagree: the SC
    // turned over, and one crosses). Stretches with no axes keep rail a on the walk's +n side (L.flip = L.rev).
    if (!keep) {
      for (const c of chains) { const f = c.vote < 0; for (const L of c.lines) L.flip = f !== !!L.rev; }
      for (const { J } of done) if (J.scL.colA && !J.scL.chain) J.scL.flip = J.scL._vote < 0;
    }
    for (const { J, m, nx, ny, g, P } of done) {
      const L = J.scL;
      // a ribbon (3D view, traceRibbon) has its rails where L.side puts them at that end
      const ci = J.scEnd ? L.pts.length - 1 : 0;
      m.forEach((y) => {
        const side = L.colA && y.x.r ? (L.side ? (y.x.r === 'a' ? 1 : -1) * L.side[ci] : (y.x.r === 'a') !== !!L.flip ? 1 : -1) : y.geo;
        y.x.L['o' + y.x.end] = [nx * g * side, ny * g * side];
      });
      // a bar closing the ladder there, from one rail to the other (it marks the split, in place of an end dot)
      const h = g + 1.5;
      J.bar = [P[0] - nx * h, P[1] - ny * h, P[0] + nx * h, P[1] + ny * h];
    }
  };
  /**
   * Where every view decides which side of a ladder each rail is on (traceAttach's sideProj): the XY plane, looking
   * down z as the XY view does, at a fixed 60 px per µm. It ignores zoom, pan and the clipping box. Every view keeps
   * those sides, so turning the 3D view, zooming, or switching to XZ / YZ never recolours a ladder. Following a pair
   * along its length, rail a stays on the same side of it from every angle. Seen from behind, a junction's axes can
   * then cross the ladder to reach their own rails, as they already did where both of a split's axes head one way.
   */
  window.traceSideProj = function () { return SIDE_PROJ; };
  const SIDE_PROJ = (p) => [p[0] * 60, p[1] * 60];
  /**
   * 3D view: each ladder as a flat ribbon lying in the XY drawing, turned with the volume.
   * - Its rail a is on the side the XY view draws it (L.flip), across the line within the XY plane: N = ±(−Ty, Tx, 0).
   * - From any angle, L.side is where N falls on screen: rail a's offset along the screen normal as a fraction of the
   *   gap, × 2.5 and clipped to ±1, so the rails stay apart until the ribbon is nearly edge-on. Rail b is opposite.
   * - Turned round about the vertical, a ladder's top rail stays on top and left and right swap, as for any object.
   *   Turned over about the horizontal, top and bottom swap. Looking down z, it is drawn exactly as in the XY view.
   * - Where the line runs along z (seen as a point in XY), the nearest direction across it is kept. A line that runs
   *   along z all the way stays flat (L.flip).
   */
  window.traceRibbon = function (lines, proj) {
    const h = 0.1; // µm: a short step, projected
    for (const L of lines) {
      L.side = null;
      if (!L.ladder || !L.colA) continue;
      const pts = L.pts, n = pts.length, sg = L.flip ? -1 : 1, N = new Array(n);
      let last = null;
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
        const tx = b[0] - a[0], ty = b[1] - a[1], lt = Math.hypot(tx, ty, b[2] - a[2]), lxy = Math.hypot(tx, ty);
        if (lt > 1e-9 && lxy > 0.2 * lt) last = [(-ty / lxy) * sg, (tx / lxy) * sg, 0];
        N[i] = last;
      }
      const first = N.find(Boolean);
      if (!first) continue;
      for (let i = 0; i < n && !N[i]; i++) N[i] = first;
      const S = pts.map(proj), side = new Float64Array(n);
      // screen px per µm across the line of sight, near this line (the projection's largest stretch)
      let s = 0;
      for (let i = 0; i < n && !s; i++) {
        if (!S[i]) continue;
        let m00 = 0, m01 = 0, m11 = 0, ok = true;
        for (let k = 0; k < 3 && ok; k++) {
          const q = pts[i].slice(); q[k] += h;
          const Q = proj(q);
          if (!Q) { ok = false; break; }
          const ax = (Q[0] - S[i][0]) / h, ay = (Q[1] - S[i][1]) / h;
          m00 += ax * ax; m01 += ax * ay; m11 += ay * ay;
        }
        if (ok) s = Math.sqrt((m00 + m11) / 2 + Math.sqrt(((m00 - m11) / 2) ** 2 + m01 * m01));
      }
      if (!(s > 0)) continue;
      const e0 = endDir(S, false), e1 = endDir(S, true);
      let prev = 1;
      for (let i = 0; i < n; i++) {
        side[i] = prev;
        if (!S[i]) continue;
        // the screen normal as strokeLadder takes it (at the ends: across the last few px)
        let d = i === 0 ? e0 : i === n - 1 ? e1 : null;
        if (!d) {
          const a = S[i - 1] || S[i], b = S[i + 1] || S[i], dx = b[0] - a[0], dy = b[1] - a[1], lt = Math.hypot(dx, dy);
          if (lt > 1e-9) d = [dx / lt, dy / lt];
        }
        const u = d && proj([pts[i][0] + h * N[i][0], pts[i][1] + h * N[i][1], pts[i][2] + h * N[i][2]]);
        if (!u) continue;
        const c = ((u[0] - S[i][0]) * -d[1] + (u[1] - S[i][1]) * d[0]) / (h * s);
        side[i] = prev = Math.max(-1, Math.min(1, 2.5 * c));
      }
      L.side = side;
    }
  };
  /** Draw the bars traceAttach set on the junctions (alphaOf: the junction's fade, or none). */
  window.traceBars = function (ctx, junctions, alphaOf) {
    for (const J of junctions || []) {
      if (!J.bar) continue;
      const [x0, y0, x1, y1] = J.bar, al = alphaOf ? alphaOf(J) : 1;
      ctx.globalAlpha = al; ctx.setLineDash([]); ctx.lineCap = 'round';
      ctx.strokeStyle = '#000'; ctx.lineWidth = 4.2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = J.color || '#fff'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };
  const DEL = -1; // the "Delete" tool in place of a chromosome number
  const toolColor = (k) => (k === DEL ? '#ec585b' : k ? chromColor(k) : '#9aa0a6');
  /** Add a hand-traced segment between nodes na and nb along path G; returns its index. ax: 'a' / 'b' for an unpaired axis. */
  function addEdge(t, na, nb, G, k, chain, ax = null) {
    const pts = G.pts.length >= 2 ? G.pts.map((p) => p.slice()) : [t.nodes[na].slice(), t.nodes[nb].slice()];
    pts[0] = t.nodes[na].slice(); pts[pts.length - 1] = t.nodes[nb].slice();
    const E = t.edges.length;
    t.edges.push(Object.assign({ a: na, b: nb, pts, length: polyLen(pts), vox: G.vox || null, isum: G.isum || 0, icnt: G.icnt || 0, guided: true }, ax ? { ax } : null));
    t.edgeChrom = grow(t.edgeChrom, E + 1); t.edgeChrom[E] = Math.max(0, k);
    t.edgeChrom2 = grow(t.edgeChrom2, E + 1);
    if (t.edgeChain) { t.edgeChain = grow(t.edgeChain, E + 1); t.edgeChain[E] = chain != null ? chain : t.edgeChain.reduce((m, v) => Math.max(m, v), 0) + 1; }
    return E;
  }
  /** Give the segments of a piece that count for chromosome kOld (0: the unassigned ones) chromosome kNew. */
  function recolour(t, edges, kOld, kNew, chain) {
    for (const i of edges) {
      if (t.edgeChrom[i] === kOld) t.edgeChrom[i] = kNew;
      else if (kOld && t.edgeChrom2[i] === kOld) t.edgeChrom2[i] = kNew;
      if (t.edgeChrom2[i] === t.edgeChrom[i]) t.edgeChrom2[i] = 0;
      if (chain != null && t.edgeChain) t.edgeChain[i] = chain;
    }
  }

  /**
   * How line-like a channel is, 0–1: synaptonemal complexes (ZYP1) are long thin lines; foci are spots and
   * DAPI is broad. On the max projection, smoothed at σ ≈ 0.07 µm, the brightest 10% of pixels are scored by
   * (|λ1| − |λ2|) / (|λ1| + |λ2|) of the Hessian (λ1 the curvature across a bright line) and averaged.
   * On the 1804 / 1805 nuclei: ZYP1 (T2) 0.55 / 0.53, the other channels 0.35–0.41.
   */
  function lineScore(mip, dims, spacing) {
    // mip: the channel's max projection along Z (projectedXY, made by the loader for opened channels). Large images
    // are max-pooled to at most ~1.5 M pixels first: the score is a statistic over the brightest pixels, and on a
    // 2560 × 2560 stack this saves seconds per channel. Images up to that size are scored exactly as before.
    let [W, H] = dims, sx = spacing[0], M;
    const f = Math.max(1, Math.ceil(Math.sqrt(W * H / 1.5e6)));
    if (f > 1) {
      const w2 = Math.floor(W / f), h2 = Math.floor(H / f);
      M = new Float32Array(w2 * h2);
      for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
        let m = -Infinity;
        for (let j = 0; j < f; j++) { const row = (y * f + j) * W + x * f; for (let i = 0; i < f; i++) if (mip[row + i] > m) m = mip[row + i]; }
        M[y * w2 + x] = m;
      }
      W = w2; H = h2; sx *= f;
    } else M = Float32Array.from(mip);
    const P = W * H;
    const smp = [];
    for (let i = 0; i < P; i += 7) smp.push(M[i]);
    smp.sort((a, b) => a - b);
    const med = smp[smp.length >> 1], hi = smp[Math.floor(0.995 * (smp.length - 1))];
    const sc = hi - med || 1;
    for (let i = 0; i < P; i++) M[i] = Math.max(0, (M[i] - med) / sc);
    const sg = Math.max(1, 0.07 / sx), r = Math.ceil(3 * sg), k = [];
    let ks = 0;
    for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sg * sg)); k.push(v); ks += v; }
    for (let i = 0; i < k.length; i++) k[i] /= ks;
    const T = new Float32Array(P), S = new Float32Array(P);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0; for (let j = -r; j <= r; j++) a += M[y * W + Math.min(W - 1, Math.max(0, x + j))] * k[j + r]; T[y * W + x] = a; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0; for (let j = -r; j <= r; j++) a += T[Math.min(H - 1, Math.max(0, y + j)) * W + x] * k[j + r]; S[y * W + x] = a; }
    const ss = [];
    for (let i = 0; i < P; i += 5) ss.push(S[i]);
    ss.sort((a, b) => a - b);
    const thr = ss[Math.floor(0.9 * (ss.length - 1))];
    let sum = 0, n = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, c = S[i];
      if (c < thr) continue;
      const xx = S[i - 1] - 2 * c + S[i + 1], yy = S[i - W] - 2 * c + S[i + W], xy = (S[i - W - 1] + S[i + W + 1] - S[i - W + 1] - S[i + W - 1]) / 4;
      const tr = xx + yy, dt = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy), l1 = (tr - dt) / 2, l2 = (tr + dt) / 2;
      if (l1 >= 0) continue;
      sum += Math.max(0, (-l1 - Math.abs(l2)) / (-l1 + Math.abs(l2) + 1e-12)); n++;
    }
    return n ? sum / n : 0;
  }

  // ------------------------------------------------------------------ suggestions: ways to continue a trace
  const angXY = (a, b) => { const la = Math.hypot(a[0], a[1]), lb = Math.hypot(b[0], b[1]); return la > 1e-9 && lb > 1e-9 ? Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (la * lb)))) : 0; };
  /** Polyline p cut at arclength L. */
  function cutAt(p, L) {
    let acc = 0;
    for (let i = 1; i < p.length; i++) {
      const l = d3(p[i], p[i - 1]);
      if (acc + l >= L) return p.slice(0, i).concat([TracePath.along([p[i - 1], p[i]], L - acc)]);
      acc += l;
    }
    return p;
  }
  /** Points every `step` µm along polyline p. */
  function resample(p, step) {
    const L = polyLen(p), n = Math.max(1, Math.round(L / step)), out = [];
    for (let i = 0; i <= n; i++) out.push(TracePath.along(p, (L * i) / n));
    return out;
  }
  /**
   * µm along polyline p to where its depth first changes by more than dzMax within w µm (where that change
   * starts), or its whole length. On the hand-traced nuclei, stopping suggestions there removed most of the
   * wrong ones that stayed on a single traced segment: those jump onto a track stacked above or below.
   */
  function zStep(p, dzMax = 0.25, w = 0.6) {
    const arc = [0];
    for (let i = 1; i < p.length; i++) arc.push(arc[i - 1] + d3(p[i], p[i - 1]));
    let j = 0;
    for (let i = 0; i < p.length; i++) {
      while (arc[i] - arc[j] > w) j++;
      let lo = Infinity, hi = -Infinity;
      for (let k = j; k <= i; k++) { if (p[k][2] < lo) lo = p[k][2]; if (p[k][2] > hi) hi = p[k][2]; }
      if (hi - lo > dzMax) return arc[j];
    }
    return arc[arc.length - 1];
  }
  /** Is point q within rXY (in XY) and rZ (in Z, at the closest place) of polyline P? */
  function nearLine(q, P, rXY = 0.15, rZ = 0.3) {
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
      let f = l2 > 0 ? ((q[0] - a[0]) * vx + (q[1] - a[1]) * vy) / l2 : 0;
      f = f < 0 ? 0 : f > 1 ? 1 : f;
      const dx = a[0] + f * vx - q[0], dy = a[1] + f * vy - q[1];
      if (dx * dx + dy * dy <= rXY * rXY && Math.abs(a[2] + f * (b[2] - a[2]) - q[2]) <= rZ) return true;
    }
    return P.length === 1 && Math.hypot(P[0][0] - q[0], P[0][1] - q[1]) <= rXY && Math.abs(P[0][2] - q[2]) <= rZ;
  }
  /**
   * Suggested continuations of a trace, from a reference trace made by the automatic tracer over the whole
   * image (R: { edges, nodes, bridges, edgeChain, gapCands, params }).
   * - Only chains of R that the trace's last `win` µm already runs along (≥ minCov of it within 0.15 µm in XY,
   *   0.3 µm in Z, and its last 0.3 µm too) are continued: where the trace and the automatic trace agree.
   * - The way on follows that chain as the tracer joined it (at junctions and across gaps), up to `lfull` µm.
   * - `end`, where the suggestion stops unless you move it, is the first gap link the chain crosses, a junction
   *   where another branch turns about as well (within `margin`), a sharp change of depth, the chain's end or `lmax`:
   *   on the hand-traced nuclei 39 of 40 (1804) and 23 of 26 (1805) suggestions were right up to there.
   * - Suggestions with less than `minLen` µm before that point are not shown: nothing is suggested where the
   *   tracer itself was unsure.
   * trail: the trace's last few µm, ending at its end. Returns [{ pts (from the end), end, full, cov }] best first.
   */
  function chainSuggestions(R, trail, o = {}) {
    const E = R.edges, Lmax = o.lmax || 5, Lfull = Math.max(Lmax, o.lfull || 15), win = o.win || 1.5;
    const minCov = o.minCov != null ? o.minCov : 0.75, minLen = o.minLen != null ? o.minLen : 0.5;
    const margin = o.margin != null ? o.margin : 0.3;
    const zRef = (R.params && R.params.zRef) || 0.3, maxBend = 75 * Math.PI / 180;
    const T = trail[trail.length - 1];
    const back = cutAt(trail.slice().reverse(), win);
    if (polyLen(back) < 0.6) return [];
    const recent = resample(back.slice().reverse(), 0.05); // older → T
    const ch = (i) => (R.edgeChain && R.edgeChain.length > i ? R.edgeChain[i] : -1 - i);
    // segments near the trace's end, and which of the recent points each chain covers
    const reach = win + 0.5, cov = new Map(), chainEdges = new Map();
    for (let i = 0; i < E.length; i++) {
      const P = E[i].pts;
      let close = false;
      for (let q = 0; q < P.length && !close; q += 2) if (Math.abs(P[q][0] - T[0]) < reach && Math.abs(P[q][1] - T[1]) < reach) close = true;
      if (!close) continue;
      const c = ch(i);
      if (!chainEdges.has(c)) { chainEdges.set(c, []); cov.set(c, new Uint8Array(recent.length)); }
      chainEdges.get(c).push(i);
      const m = cov.get(c);
      for (let k = 0; k < recent.length; k++) if (!m[k] && nearLine(recent[k], P)) m[k] = 1;
    }
    const nTail = Math.max(1, Math.round(0.3 / 0.05));
    const atNode = new Map(), brAt = new Map(), gapAt = new Map();
    const add = (m, n, v) => { if (!m.has(n)) m.set(n, []); m.get(n).push(v); };
    E.forEach((e, i) => { add(atNode, e.a, i); add(atNode, e.b, i); });
    R.bridges.forEach((b, bi) => { if (b.on !== false) { add(brAt, b.a, bi); add(brAt, b.b, bi); } });
    (R.gapCands || []).forEach((g) => { if (!g.user) { add(gapAt, g.a, g); add(gapAt, g.b, g); } });
    const fromNode = (e, n) => (E[e].a === n ? E[e].pts : E[e].pts.slice().reverse());
    const far = (e, n) => (E[e].a === n ? E[e].b : E[e].a);
    const armXY = (pts, L = 0.5) => { const a = TracePath.along(pts, Math.min(L, polyLen(pts))); return [a[0] - pts[0][0], a[1] - pts[0][1]]; };
    const armZ = (pts, L = 0.5) => TracePath.meanZ(pts, 0, Math.min(L, polyLen(pts)));
    const turnCost = (pts, P) => {
      const bk = cutAt(pts.slice().reverse(), 0.6), th = Math.PI - angXY(armXY(bk), armXY(P));
      return (th / maxBend) ** 2 + 1.5 * ((armZ(bk) - armZ(P)) / zRef) ** 2;
    };
    const gapCost = (n, m) => { for (const g of gapAt.get(n) || []) if ((g.a === n && g.b === m) || (g.b === n && g.a === m)) return g.cost; return null; };
    /** Continue pts from node n (reached along e) along e's chain, up to Lfull; .stop = length at the first unsure choice. */
    const onward = (e, n, pts, seen) => {
      let len = polyLen(pts), stop = null;
      const joins = [];
      for (let guard = 0; guard < 400 && len < Lfull; guard++) {
        let next = null;
        for (const f of atNode.get(n) || []) if (f !== e && !seen.has(f) && ch(f) === ch(e)) { next = { f, n }; break; }
        if (next) { // through a junction: how much better than the other branches it turns
          const c = turnCost(pts, fromNode(next.f, n));
          let alt = Infinity;
          for (const g of atNode.get(n) || []) if (g !== e && g !== next.f && !seen.has(g)) alt = Math.min(alt, turnCost(pts, fromNode(g, n)) - c);
          joins.push({ len, kind: 'junction', cost: c, alt });
        }
        if (!next) for (const bi of brAt.get(n) || []) {
          const b = R.bridges[bi], other = b.a === n ? b.b : b.a, f = b.a === n ? b.eb : b.ea;
          if (f >= 0 && f < E.length && !seen.has(f) && (E[f].a === other || E[f].b === other) && ch(f) === ch(e)) { next = { f, n: other, jump: true, b }; break; }
        }
        if (next && next.jump) { // across a gap: the tracer's cost for it, and how much better than the other candidates
          const c = gapCost(n, next.n);
          let alt = Infinity;
          for (const g of gapAt.get(n) || []) { const m = g.a === n ? g.b : g.a; if (m !== next.n && c != null) alt = Math.min(alt, g.cost - c); }
          const b = next.b;
          joins.push({ len, kind: b.forced ? 'forced' : b.linked ? 'linked' : b.bright ? 'bright' : b.user ? 'user' : 'gap', cost: c, alt, d: b.length || d3(b.pa, b.pb), pa: b.pa, pb: b.pb });
        }
        // where the suggestion stops by default: at every gap link (12 of 93 gap links the suggestions crossed on
        // 1804 were wrong, and nothing the tracer records tells which), and at a junction where another branch
        // turns about as well (within margin)
        if (next && stop == null) { const j = joins[joins.length - 1]; if (o.sure ? !o.sure(j) : j.kind !== 'junction' || !(j.alt >= margin)) stop = len; }
        if (!next) break; // the chain ends
        if (next.jump) pts.push(R.nodes[next.n].slice());
        seen.add(next.f);
        const P = fromNode(next.f, next.n);
        for (let i = 1; i < P.length; i++) pts.push(P[i]);
        e = next.f; n = far(next.f, next.n); len = polyLen(pts);
      }
      const r = cutAt(pts, Lfull);
      r.stop = stop != null ? Math.min(stop, polyLen(r)) : polyLen(r);
      r.joins = joins;
      return r;
    };
    const out = [];
    for (const [c, m] of cov) {
      let n = 0;
      for (let k = 0; k < m.length; k++) n += m[k];
      const f = n / m.length;
      let tail = 0;
      for (let k = m.length - nTail; k < m.length; k++) if (k >= 0) tail += m[k];
      if (f < minCov || tail < 0.66 * nTail) continue;
      // where the trace's end lies on the chain
      let bi = -1, bj = -1, bd = Infinity;
      for (const i of chainEdges.get(c)) {
        const P = E[i].pts;
        for (let q = 0; q < P.length; q++) { const d = Math.hypot(P[q][0] - T[0], P[q][1] - T[1]) + 0.3 * Math.abs(P[q][2] - T[2]); if (d < bd) { bd = d; bi = i; bj = q; } }
      }
      if (bi < 0) continue;
      // both ways along the chain from there; the way on is the one the trace has not come along
      let best = null;
      for (const s of [1, -1]) {
        const P = E[bi].pts, part = s > 0 ? P.slice(bj) : P.slice(0, bj + 1).reverse(), nd = s > 0 ? E[bi].b : E[bi].a;
        const pts = onward(bi, nd, [T.slice()].concat(part.slice(1)), new Set([bi]));
        const head = resample(cutAt(pts, 0.5), 0.05);
        const back2 = head.filter((q) => nearLine(q, back, 0.12, 0.3)).length / head.length;
        if (polyLen(pts) < 0.3) continue;
        if (!best || back2 < best.back2) best = { pts, back2 };
      }
      if (!best || best.back2 > 0.5) continue;
      // and where it changes depth sharply (a jump onto a stacked track; SC tracks mostly stay in their layer)
      const end = Math.min(best.pts.stop, Lmax, zStep(best.pts, o.zStep || 0.25)), full = polyLen(best.pts);
      if (end < minLen) continue; // the tracer is unsure right here: no suggestion
      out.push({ pts: best.pts, end, full, cov: f, chain: c, joins: best.pts.joins });
    }
    out.sort((a, b) => b.cov - a.cov);
    // one suggestion per way: drop one that runs along a better one
    const res = [];
    for (const g of out) {
      const head = resample(cutAt(g.pts, g.end), 0.1);
      if (res.some((h) => head.filter((q) => nearLine(q, cutAt(h.pts, Math.max(h.end, g.end)), 0.12, 0.3)).length > 0.7 * head.length)) continue;
      res.push(g);
      if (res.length >= (o.k || 3)) break;
    }
    return res;
  }
  window.TraceSuggest = { chainSuggestions };

  /**
   * Minimum-cost path through the image inside a painted band (3D Dijkstra on voxels). The band is
   * every voxel whose XY distance to the stroke is ≤ R (any Z); cost favours bright voxels near the
   * stroke's centre line and penalises Z steps, so the path stays on the track and in its layer.
   */
  function guidePath(app, img, stroke, R, ends, zHint, sigma = 0, strict = true, zWin = 0) {
    const [W, H, D] = app.dims, [sx, sy, sz] = app.spacing, WH = W * H, I = img.data;
    // drawn on a single slice: the path stays within ±zWin µm of it (and prefers to stay close)
    const zLo = zHint != null && zWin > 0 ? Math.max(0, Math.floor(zHint - zWin / sz)) : 0;
    const zHi = zHint != null && zWin > 0 ? Math.min(D - 1, Math.ceil(zHint + zWin / sz)) : D - 1;
    // stroke resampled to half-pixel steps (µm, xy)
    const S = [stroke[0]];
    for (let i = 1; i < stroke.length; i++) {
      const a = S[S.length - 1], b = stroke[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(d / (0.5 * sx));
      for (let k = 1; k <= n; k++) S.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
    for (const p of S) { mnx = Math.min(mnx, p[0]); mny = Math.min(mny, p[1]); mxx = Math.max(mxx, p[0]); mxy = Math.max(mxy, p[1]); }
    const x0 = Math.max(0, Math.floor((mnx - R) / sx) - 1), x1 = Math.min(W - 1, Math.ceil((mxx + R) / sx) + 1);
    const y0 = Math.max(0, Math.floor((mny - R) / sy) - 1), y1 = Math.min(H - 1, Math.ceil((mxy + R) / sy) + 1);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, BP = bw * bh;
    // XY distance of each band pixel to the stroke, and how far along the stroke its nearest point is.
    // Where the stroke passes a pixel twice (a self-crossing or a tight bend) both positions are kept.
    const dxy = new Float32Array(BP).fill(Infinity), arc = new Float32Array(BP), d2 = new Float32Array(BP).fill(Infinity), arc2 = new Float32Array(BP).fill(NaN);
    const rx = Math.ceil(R / sx) + 1, ry = Math.ceil(R / sy) + 1;
    let s0 = 0;
    for (let s = 1; s < S.length || s === 1; s++) {
      const a = S[s - 1], b = S[Math.min(s, S.length - 1)];
      const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy, sl = Math.sqrt(l2);
      const ax = Math.round(Math.min(a[0], b[0]) / sx), bx = Math.round(Math.max(a[0], b[0]) / sx);
      const ay = Math.round(Math.min(a[1], b[1]) / sy), by = Math.round(Math.max(a[1], b[1]) / sy);
      for (let y = Math.max(y0, ay - ry); y <= Math.min(y1, by + ry); y++) {
        for (let x = Math.max(x0, ax - rx); x <= Math.min(x1, bx + rx); x++) {
          const px = x * sx, py = y * sy;
          let tt = l2 ? ((px - a[0]) * vx + (py - a[1]) * vy) / l2 : 0;
          tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
          const d = Math.hypot(a[0] + tt * vx - px, a[1] + tt * vy - py), q = (y - y0) * bw + (x - x0);
          if (d > R) continue; // only stroke positions within the band count
          const ac = s0 + tt * sl;
          if (dxy[q] === Infinity || Math.abs(ac - arc[q]) <= 2 * R) { if (d < dxy[q]) { dxy[q] = d; arc[q] = ac; } }
          else if (isNaN(arc2[q]) || Math.abs(ac - arc2[q]) <= 2 * R) { if (d < d2[q]) { d2[q] = d; arc2[q] = ac; } }
          else if (d < Math.max(dxy[q], d2[q])) { if (dxy[q] > d2[q]) { dxy[q] = d; arc[q] = ac; } else { d2[q] = d; arc2[q] = ac; } }
        }
      }
      s0 += sl;
    }
    for (let q = 0; q < BP; q++) if (d2[q] < dxy[q]) dxy[q] = d2[q]; // band distance = nearest pass
    const inBand = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && dxy[(y - y0) * bw + (x - x0)] <= R;
    // the stroke position on this pixel nearest to the path's progress p (NaN if both are too far)
    const arcNear = (q, p) => { const a = arc[q], b = arc2[q], da = Math.abs(a - p), db = isNaN(b) ? Infinity : Math.abs(b - p); return Math.min(da, db) > R ? NaN : da <= db ? a : b; };
    const N = BP * D, lid = (x, y, z) => z * BP + (y - y0) * bw + (x - x0);
    // the band's voxels, sharpened along Z as the tracer does (Richardson–Lucy, measured axial blur),
    // which separates stacked tracks
    const J = new Float32Array(N), vals = [];
    let mx = 0;
    for (let q = 0; q < BP; q++) if (dxy[q] <= R) { const c = (y0 + ((q / bw) | 0)) * W + x0 + (q % bw); for (let z = 0; z < D; z++) { const v = I[z * WH + c]; J[z * BP + q] = v; if (v > mx) mx = v; } }
    if (sigma > 0.6 * sz && D > 4) {
      const sg = sigma / sz, r = Math.max(1, Math.ceil(3 * sg)), ker = [];
      let ks = 0;
      for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sg * sg)); ker.push(v); ks += v; }
      for (let i = 0; i < ker.length; i++) ker[i] /= ks;
      const bg = 0.01 * mx + 1e-6, d = new Float64Array(D), est = new Float64Array(D), b = new Float64Array(D), qq = new Float64Array(D);
      const blur = (src, dst) => { for (let z = 0; z < D; z++) { let a = 0; for (let j = -r; j <= r; j++) { const zz = z + j < 0 ? 0 : z + j >= D ? D - 1 : z + j; a += src[zz] * ker[j + r]; } dst[z] = a; } };
      for (let q = 0; q < BP; q++) {
        if (!(dxy[q] <= R)) continue;
        for (let z = 0; z < D; z++) { d[z] = J[z * BP + q] + bg; est[z] = d[z]; }
        for (let it = 0; it < 20; it++) {
          blur(est, b);
          for (let z = 0; z < D; z++) qq[z] = d[z] / Math.max(b[z], 1e-9);
          blur(qq, b);
          for (let z = 0; z < D; z++) est[z] *= b[z];
        }
        for (let z = 0; z < D; z++) J[z * BP + q] = Math.max(0, est[z] - bg);
      }
    }
    // robust intensity scale inside the band
    for (let q = 0; q < BP; q++) if (dxy[q] <= R) for (let z = 0; z < D; z++) vals.push(J[z * BP + q]);
    if (!vals.length) return null;
    const sorted = Float32Array.from(vals).sort();
    const lo = sorted[Math.floor(0.5 * (sorted.length - 1))], hi = Math.max(lo + 1e-9, sorted[Math.floor(0.995 * (sorted.length - 1))]);
    const norm = (v) => { const n = (v - lo) / (hi - lo); return n < 0 ? 0 : n > 1 ? 1 : n; };
    const zr = zHint != null ? Math.max(1, Math.round(0.3 / sz)) : D;
    // path end voxels: a snapped trace point, or every bright voxel near the stroke end (any layer, or
    // near the shown slice) — the search then picks the layer with the best continuous track
    const endVox = (k) => {
      const sn = ends[k];
      if (sn) return [[Math.round(sn.p[0] / sx), Math.round(sn.p[1] / sy), Math.max(0, Math.min(D - 1, Math.round(sn.p[2] / sz)))]];
      const c = k ? S[S.length - 1] : S[0], all = [];
      let bv = -Infinity;
      for (let y = Math.max(y0, Math.round((c[1] - R) / sy)); y <= Math.min(y1, Math.round((c[1] + R) / sy)); y++) {
        for (let x = Math.max(x0, Math.round((c[0] - R) / sx)); x <= Math.min(x1, Math.round((c[0] + R) / sx)); x++) {
          if (Math.hypot(x * sx - c[0], y * sy - c[1]) > R) continue;
          for (let z = zHint != null ? Math.max(zLo, zHint - zr) : 0; z <= (zHint != null ? Math.min(zHi, zHint + zr) : D - 1); z++) {
            const v = norm(J[lid(x, y, z)]);
            all.push([x, y, z, v]);
            if (v > bv) bv = v;
          }
        }
      }
      return all.filter((p) => p[3] >= 0.5 * bv).map((p) => p.slice(0, 3));
    };
    const srcs = endVox(0), dsts = endVox(1);
    if (!srcs.length || !dsts.length) return null;
    const cost = new Float32Array(N).fill(-1);
    const costAt = (x, y, z, q) => {
      if (cost[q] < 0) {
        const n = norm(J[q]), r = Math.min(1, dxy[(y - y0) * bw + (x - x0)] / R);
        const zf = zWin > 0 && zHint != null ? (Math.abs(z - zHint) * sz) / zWin : 0;
        cost[q] = (1 + 3 * r * r) * (1 + 2 * zf * zf) / ((0.03 + n) * (0.03 + n));
      }
      return cost[q];
    };
    const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
    const hd = [], hq = [];
    const push = (d, q) => { hd.push(d); hq.push(q); let i = hd.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= hd[i]) break; [hd[p], hd[i]] = [hd[i], hd[p]]; [hq[p], hq[i]] = [hq[i], hq[p]]; i = p; } };
    const pop = () => {
      const d = hd[0], q = hq[0], ld = hd.pop(), lq = hq.pop();
      if (hd.length) {
        hd[0] = ld; hq[0] = lq;
        let i = 0;
        for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hd.length && hd[l] < hd[m]) m = l; if (r < hd.length && hd[r] < hd[m]) m = r; if (m === i) break; [hd[m], hd[i]] = [hd[i], hd[m]]; [hq[m], hq[i]] = [hq[i], hq[m]]; i = m; }
      }
      return [d, q];
    };
    const inBox = (p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
    // prog: how far along the stroke the path to each voxel has got. A step may only move to a pixel
    // the stroke passes near that progress, so the path cannot jump between stretches of the stroke
    // that run close together (two sides of a bend) but can go straight through a self-crossing.
    const forced = new Set(), isDst = new Uint8Array(N), prog = new Float32Array(N);
    for (const p of srcs) if (inBox(p)) { const q = lid(...p); forced.add(q); dist[q] = 0; prog[q] = Math.min(arc[q % BP], isNaN(arc2[q % BP]) ? Infinity : arc2[q % BP]); push(0, q); }
    for (const p of dsts) if (inBox(p)) { const q = lid(...p); forced.add(q); isDst[q] = 1; }
    if (!hd.length) return null;
    const allowed = (x, y, z) => (inBand(x, y) && z >= zLo && z <= zHi) || forced.has(lid(x, y, z));
    let tq = -1;
    while (hd.length) {
      const [d, q] = pop();
      if (d > dist[q]) continue;
      if (isDst[q] && (!strict || prog[q] >= s0 - 3 * R)) { tq = q; break; } // s0 = stroke length: the path must have come all the way
      const z = (q / BP) | 0, r = q - z * BP, y = y0 + ((r / bw) | 0), x = x0 + (r % bw), cq = costAt(x, y, z, q), pq = prog[q];
      for (let dz = -1; dz <= 1; dz++) {
        const zz = z + dz; if (zz < 0 || zz >= D) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < y0 || yy > y1) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if ((!dx && !dy && !dz) || xx < x0 || xx > x1 || !allowed(xx, yy, zz)) continue;
            let pn = pq;
            if (strict && inBand(xx, yy)) { pn = arcNear((yy - y0) * bw + (xx - x0), pq); if (isNaN(pn)) continue; }
            const u = lid(xx, yy, zz);
            // Z steps count double, so the path changes layer only when the image says so
            const nd = d + Math.hypot(dx * sx, dy * sy, 2 * dz * sz) * 0.5 * (cq + costAt(xx, yy, zz, u));
            if (nd < dist[u]) { dist[u] = nd; prev[u] = q; prog[u] = pn; push(nd, u); }
          }
        }
      }
    }
    if (tq < 0) return null;
    const path = [];
    for (let q = tq; q >= 0; q = prev[q]) path.push(q);
    path.reverse();
    // voxel path -> µm points, with sub-voxel Z from the local intensity profile, then smoothed
    const vox = [], raw = [];
    for (const q of path) {
      const z = (q / BP) | 0, r = q - z * BP, y = y0 + ((r / bw) | 0), x = x0 + (r % bw);
      vox.push(z * WH + y * W + x);
      let sw = 0, sz2 = 0;
      for (let k = Math.max(0, z - 2); k <= Math.min(D - 1, z + 2); k++) { const wv = Math.max(0, J[lid(x, y, k)] - lo); sw += wv; sz2 += wv * k; }
      raw.push([x * sx, y * sy, (sw > 0 ? sz2 / sw : z) * sz]);
    }
    const pts = raw.map((p, i) => {
      if (i === 0 || i === raw.length - 1) return p;
      const h = Math.min(3, i, raw.length - 1 - i), s = [0, 0, 0];
      for (let k = -h; k <= h; k++) { s[0] += raw[i + k][0]; s[1] += raw[i + k][1]; s[2] += raw[i + k][2]; }
      return s.map((v) => v / (2 * h + 1));
    });
    if (ends[0]) pts[0] = ends[0].p.slice();
    if (ends[1]) pts[pts.length - 1] = ends[1].p.slice();
    let isum = 0;
    for (const v of vox) isum += I[v];
    // band membership of any µm point (for replacing segments inside the band)
    const inBandUm = (p) => inBand(Math.round(p[0] / sx), Math.round(p[1] / sy));
    return { pts, vox: Int32Array.from(new Set(vox)), isum, icnt: vox.length, inBandUm };
  }

  // ------------------------------------------------------------------ App: state & edits
  Object.assign(App.prototype, {
    /** Trace tool: suggest ways on from the end of the trace being drawn, up to this many µm (0: off). */
    traceSuggestLen: 5,
    async runTrace(inputs, params) {
      const first = this.nextId;
      // A nucleus (Analyze › Nuclei) traced inside its region: its labels go into the one labels layer all nuclei share,
      // and its ridge mask stays region-sized with the trace (whole-image layers for each nucleus would take ~1 GB each
      // on a large stack)
      const reg = this.nucActive ? this.nucActive() : null;
      const local = !!(reg && this.roiPart());
      const r = await this.runOp(ANALYSIS_DEFS.trace, inputs, params, local ? { keepLocal: true } : undefined);
      if (!r) return;
      const T = r.res.trace;
      // the suggestions while tracing follow this result, as it came out (later edits do not change it)
      const refImg = inputs.find((L) => L && L.kind === 'intensity');
      if (refImg) this.traceSetRef(T, refImg);
      let labels, maskLayer = null, maskLocal = null;
      if (local) {
        const part = r.part, lab = r.res.layers.find((L) => L.kind === 'labels'), ridge = r.res.layers.find((L) => L.kind === 'mask' && /^Ridge/.test(L.name || ''));
        maskLocal = { box: part, data: ridge ? ridge.data : inputs[0] && inputs[0].kind === 'mask' ? this.roiCrop(inputs[0].data, part) : null };
        labels = this.nucLabelsLayer();
        // the nucleus traced before: its labels go (only its own, where its tube was)
        if (this.trace && this.trace.maskLocal && this.trace.labelsLayer === labels) this.nucClearLabels(this.trace);
        if (lab) this.nucPasteLabels(labels, part, lab.data, T.n, maskLocal.data);
      } else {
        const added = this.layers.filter((L) => L.id >= first);
        labels = added.find((L) => L.kind === 'labels');
        if (labels) labels.disp.visible = false; // the Chromosomes layer starts hidden (the trace lines show the result)
        const ridge = added.find((L) => L.kind === 'mask' && L.name.startsWith('Ridge'));
        const skeleton = added.find((L) => L.kind === 'mask' && L.name.startsWith('Skeleton'));
        if (ridge) ridge.disp.visible = false;
        if (skeleton) skeleton.disp.visible = false;
        maskLayer = ridge || inputs[0];
      }
      const old = this.trace;
      this.trace = {
        edges: T.edges, nodes: T.nodes, bridges: T.bridges, edgeChrom: T.edgeChrom, edgeChrom2: new Int32Array(T.edges.length),
        edgeChain: T.edgeChain, gapCands: T.gapCands || [], mode: T.mode, nChains: T.nChains, warnings: T.warnings || [],
        n: T.n, params: T.params, labelsLayer: labels, maskLayer, maskLocal, visible: true, sel: null, undo: [], shared: false,
        clickMode: 'trace', active: 1, anchor: null, version: T.version || '', deconv: T.deconv || null,
        imageLayer: inputs.find((L) => L && L.kind === 'intensity') || null,
      };
      this.selectedLabel = 0;
      this.traceLabelsInit();
      const kept = old ? this.traceCarryOver(old, this.trace) : 0;
      this.traceSummary();
      this.layersChanged();
      if (kept) this.traceChanged(); else this.ui.refreshTrace();
    },
    /**
     * Hand-drawn (Guide) segments and the hand links between them survive a new automatic trace:
     * they are added to it with their chromosomes, and the automatic pieces then come in unassigned
     * so they do not clash with your numbering. Returns the number of segments kept.
     */
    traceCarryOver(old, t) {
      const keep = old.edges.map((e, i) => i).filter((i) => old.edges[i].guided);
      if (!keep.length) return 0;
      t.edgeChrom = new Int32Array(t.edges.length);
      const nodeMap = new Map();
      const node = (id) => { if (!nodeMap.has(id)) nodeMap.set(id, newNode(t, old.nodes[id])); return nodeMap.get(id); };
      const E0 = t.edges.length, n = keep.length;
      t.edgeChrom = grow(t.edgeChrom, E0 + n); t.edgeChrom2 = grow(t.edgeChrom2, E0 + n);
      if (t.edgeChain) t.edgeChain = grow(t.edgeChain, E0 + n);
      let chain = t.edgeChain ? t.edgeChain.reduce((m, v) => Math.max(m, v), 0) : 0;
      keep.forEach((i, j) => {
        const e = old.edges[i];
        t.edges.push(Object.assign({}, e, { a: node(e.a), b: node(e.b) }, e.to ? { to: { n: node(e.to.n), r: e.to.r } } : null));
        t.edgeChrom[E0 + j] = old.edgeChrom[i]; t.edgeChrom2[E0 + j] = old.edgeChrom2[i];
        if (t.edgeChain) t.edgeChain[E0 + j] = ++chain;
      });
      const at = (nd) => t.edges.findIndex((e, i) => i >= E0 && (e.a === nd || e.b === nd));
      for (const b of old.bridges) {
        if (!b.user || b.on === false || !nodeMap.has(b.a) || !nodeMap.has(b.b)) continue;
        const a = nodeMap.get(b.a), c = nodeMap.get(b.b);
        t.bridges.push(Object.assign({}, b, { a, b: c, ea: at(a), eb: at(c) }));
      }
      t.clickMode = old.clickMode || t.clickMode; t.active = old.active != null ? old.active : t.active;
      if (old.n > t.n) t.n = old.n;
      const len = keep.reduce((s, i) => s + old.edges[i].length, 0);
      this.toast(`Automatic trace finished. Your ${n} hand-drawn segment${n > 1 ? 's' : ''} (${fmtNum(len)} µm) ${n > 1 ? 'were' : 'was'} kept; the automatic pieces were added unassigned (muted) for you to paint.` +
        (old.mode !== 'manual' ? ' Assignments of the previous automatic pieces were not carried over.' : ''), 'warn');
      return n;
    },
    /** Start editing without an automatic trace: an empty trace on the chosen image, for drawing chromosomes with Guide. */
    traceStartManual() {
      if (!this.dims) return this.toast('Open an image first');
      const form = this.ui.anaForms.trace, p = (form && form.params) || {};
      const N = this.dims[0] * this.dims[1] * this.dims[2];
      const ok = (L) => L && L.kind === 'intensity' && L.data && L.data.length === N;
      // the tracing form's input, which defaults to the SC channel (the most line-like one)
      const fi = form && form.firstInput();
      const img = ok(fi) ? fi : this.traceSCChannel() || this.layers.find((L) => ok(L) && L.disp.visible) || this.layers.find(ok);
      if (!img) return this.toast('Editing by hand needs an intensity image (the ZYP1 channel) — choose it as the tracing input', 'warn');
      const sz = this.spacing[2];
      let deconv = null;
      if (p.deconvZ !== false && p.deconvZ !== 'false' && this.dims[2] > 4) {
        let sg = parseFloat(p.deconvSigma), how = 'set by hand';
        if (!(sg > 0)) { const zw = this.traceZProfile(img); sg = isFinite(zw.fwhm) ? 0.9 * zw.fwhm / 2.3548 : NaN; how = 'measured'; }
        deconv = sg > 0.6 * sz ? { sigma: sg, iters: 20, how } : { skipped: isFinite(sg) ? 'axial blur below one Z step' : 'could not measure the axial blur' };
      }
      this.trace = {
        edges: [], nodes: {}, bridges: [], edgeChrom: new Int32Array(0), edgeChrom2: new Int32Array(0), edgeChain: new Int32Array(0), gapCands: [],
        mode: 'manual', nChains: 0, warnings: [], n: Math.max(1, Math.round(+p.n || DEFAULT_CHROMOSOMES)),
        params: { width: 0.15, maxGap: 0, maxBend: Math.PI / 3, minLen: 0, zPenalty: 1.5, zRef: Math.max(0.2, 3 * sz) },
        labelsLayer: null, maskLayer: null, visible: true, sel: null, undo: [], shared: false, clickMode: 'trace', active: 1, anchor: null,
        version: this.tracer.VERSION, deconv, imageLayer: img, source: img.name,
      };
      this.selectedLabel = 0;
      this.traceSummary();
      this.ui.showTab && this.ui.showTab('analyze');
      if (this.tool !== 'trace') this.ui.toggleTraceEdit(); else { this.ui.refreshTrace(); this.requestRender(); }
      this.toast(`Tracing by hand on "${img.name}"${this.nucRole && img === this.nucRole('ZYP1') ? " (labelled ZYP1 in Layers)" : img === this.traceSCChannel() ? " (the most line-like channel, so most likely the SC / ZYP1 channel)" : ""} — if that is not the SC (ZYP1) channel, pick it under "Trace on" in the Edit panel. Click points along a chromosome with Trace. You can start the automatic trace at any time; your drawn segments are kept.`, 'warn');
    },
    traceSummary() {
      const t = this.trace;
      if (!t) return null;
      t.summary = this.tracer.summarize(t);
      return t.summary;
    },
    /**
     * A new voxel size (f: new / old voxel size along x, y, z; App.rescaleUm): trace t's points are kept in µm, so they
     * are scaled to stay on the same voxels, and its lengths are measured again. Its undo steps too (they share, or
     * keep, edges, bridges and gap candidates; each object is scaled once, and point arrays are replaced, never changed
     * in place, as several objects can share one), and a click waiting for the next. In place; t need not be the trace
     * being edited. It then counts as changed: its .traces file has the old µm and voxel size.
     */
    traceRescale(t, f) {
      if (!t) return;
      const S = (p) => (Array.isArray(p) && p.length === 3 ? [p[0] * f[0], p[1] * f[1], p[2] * f[2]] : p);
      // a length along a path, scaled as its ends' distance (exact for a straight bridge; close for a gently bent one)
      const relen = (len, a0, b0, a1, b1) => { const d0 = a0 && b0 ? d3(a0, b0) : 0; return len != null && d0 > 0 ? len * d3(a1, b1) / d0 : len; };
      if (t.nodes instanceof Map) for (const [k, p] of t.nodes) t.nodes.set(k, S(p));
      else for (const k of Object.keys(t.nodes || {})) t.nodes[k] = S(t.nodes[k]);
      const edges = new Set(t.edges || []), bridges = new Set(t.bridges || []), gaps = new Set(t.gapCands || []), tips = new Set([t.tip]);
      for (const s of t.undo || []) {
        (s.edges || []).forEach((e) => edges.add(e)); (s.bridges || []).forEach((b) => bridges.add(b)); (s.gaps || []).forEach((g) => gaps.add(g)); tips.add(s.tip);
      }
      for (const e of edges) if (e && e.pts) { e.pts = e.pts.map(S); e.length = polyLen(e.pts); }
      for (const b of bridges) if (b && b.pa && b.pb) { const pa = S(b.pa), pb = S(b.pb); b.length = relen(b.length, b.pa, b.pb, pa, pb); b.pa = pa; b.pb = pb; }
      for (const g of gaps) if (g && g.pa && g.pb) { const pa = S(g.pa), pb = S(g.pb); g.d = relen(g.d, g.pa, g.pb, pa, pb); g.pa = pa; g.pb = pb; }
      for (const x of tips) if (x && x.p) x.p = S(x.p);
      t.sugg = null;
      t.edits = (t.edits || 0) + 1;   // unsaved: Save writes the new voxel size and µm
      t.summary = this.tracer.summarize(t);
    },
    /** Drop a suggestions reference made with the old voxel size (stopping it if it is still running): it is made again when needed. */
    traceDropRef(R) {
      if (R && R.worker) { try { R.worker.w.terminate(); } catch (e) { /* gone */ } }
      return null;
    },
    traceSnapshot() {
      const t = this.trace;
      // the homologues closed into loops before this edit (traceChanged asks about any it closes)
      if (!t._loopBase) t._loopBase = new Set(homologsNow(t).filter((x) => x.loop).map((x) => x.name));
      // shallow copies: hand edits replace edge/bridge objects rather than changing them (except bridge.on)
      t.undo.push({ c: t.edgeChrom.slice(), c2: t.edgeChrom2.slice(), ch: t.edgeChain ? t.edgeChain.slice() : null, edges: t.edges.slice(),
        bridges: t.bridges.slice(), on: t.bridges.map((b) => b.on), gaps: (t.gapCands || []).slice(),
        // where a trace being drawn had got to: undo steps back along it (as in SNT)
        tip: t.tip ? Object.assign({}, t.tip, t.tip.own ? { own: t.tip.own.slice() } : null) : null });
      if (t.undo.length > 200) t.undo.shift();
    },
    traceUndo() {
      const t = this.trace;
      if (!t || !t.undo.length) return this.toast('Nothing to undo');
      const s = t.undo.pop();
      t.edgeChrom = s.c; t.edgeChrom2 = s.c2;
      if (s.edges) { t.edges = s.edges; t.edgeChain = s.ch; t.gapCands = s.gaps; t.bridges = s.bridges; }
      s.on.forEach((on, i) => { t.bridges[i].on = on; });
      // a delete that renumbered chromosomes: their colours, hidden set and the active one go back too
      if (s.renum) { t.colors = s.renum.colors; t.hidden = s.renum.hidden; t.gone = s.renum.gone; if (s.renum.added) t.added = s.renum.added; t.active = s.renum.active; this.selectedLabel = s.renum.selectedLabel; this.ui.segLastList = null; }
      t.anchor = null; t.linkFrom = null; t.sel = null;
      // undo steps back along a trace still being drawn (the same one: sid), never into one already finished
      t.tip = t.clickMode === 'trace' && t.tip && s.tip && s.tip.sid === t.tip.sid ? s.tip : null;
      this.traceChanged();
    },
    // ---------------------------------------------------------------- Trace tool (click to click, as in SNT)
    /**
     * The path-search cache for an image (Z-sharpened like the tracer), or null with a message. img: the channel the
     * path follows, by default the trace's (ZYP1) channel; unpaired axes follow the axis channel (traceImageFor).
     */
    tracePathCache(img = this.traceImage()) {
      const t = this.trace;
      if (!img) { this.toast('Tracing needs the intensity image (the ZYP1 channel) — open or keep that channel loaded', 'warn'); return null; }
      // axial blur for Z sharpening: the tracer's own measurement for its input channel, else measured once
      // for this channel (imported traces, or another channel picked under "Trace on")
      let sg;
      if (img === t.imageLayer && t.deconv) sg = t.deconv.sigma || 0;
      else {
        this._sigmaFor = this._sigmaFor || new WeakMap();
        if (!this._sigmaFor.has(img)) {
          let s = 0;
          if (this.dims[2] > 4) { const zw = this.traceZProfile(img), v = isFinite(zw.fwhm) ? 0.9 * zw.fwhm / 2.3548 : 0; s = v > 0.6 * this.spacing[2] ? v : 0; }
          this._sigmaFor.set(img, s);
        }
        sg = this._sigmaFor.get(img);
      }
      // one cache per channel (the SC and the axis channel), so switching between them does not start over
      let C = (this._pathCaches || []).find((c) => c.img === img && c.I === img.data && c.sigma === sg);
      if (!C) { C = TracePath.makeCache(img, this.dims, this.spacing, sg); this._pathCaches = [C, ...(this._pathCaches || []).filter((c) => c.img !== img)].slice(0, 2); }
      return C;
    },
    /**
     * The axial blur of an image (tracing.js zProfileWidth), measured inside the clipping box when one is set and not
     * tiny: measuring a whole 2560 × 2560 × 61 channel froze the window for 3 s at the first click.
     */
    traceZProfile(img) {
      const part = this.roiPart();
      if (part && part.w * part.h >= 64 * 64) return this.tracer.zProfileWidth(this.roiCrop(img.data, part), this.proc.makeCtx([part.w, part.h, part.d], this.spacing));
      return this.tracer.zProfileWidth(img.data, this.proc.makeCtx(this.dims, this.spacing));
    },
    /**
     * The channel unpaired axes are traced on (ASY1, say): picked under "Axes on", else the channel picked last time
     * (by name, so the next file with the same channels uses it too), else none (null: the trace's own channel is used).
     */
    traceAxisImage() {
      const t = this.trace, N = this.dims ? this.dims[0] * this.dims[1] * this.dims[2] : 0;
      const ok = (L) => L && L.kind === 'intensity' && this.layers.includes(L) && L.data && L.data.length === N;
      if (!t) return null;
      if (ok(t.axisOn)) return t.axisOn;
      let name = null;
      try { name = localStorage.getItem('synaptoSnap.axisChannel'); } catch (e) { /* storage off */ }
      return (name && this.layers.find((L) => ok(L) && L.name === name)) || null;
    },
    /** The channel a stretch follows: the axis channel for an unpaired axis (ax 'a' / 'b'), else the trace's channel. */
    traceImageFor(ax) { return (ax && this.traceAxisImage()) || this.traceImage(); },
    /**
     * A click in a slice view as voxel(s) on the track there. On a single slice: the brightest voxel within
     * ±3 px and ±0.2 µm of the slice. On a max projection the depth is not known from the click: every bright
     * layer at that spot is kept as a candidate, and the path search picks the one the track continues into
     * (taking the brightest layer put about one click in five on another, stacked track).
     * Returns an array of voxels, best guess first.
     */
    traceClickVoxels(at, img) {
      const C = this.tracePathCache(img);
      if (!C) return null;
      const v = at.view, ax = v.axis, i = v.index, a = at.u - 0.5, b = at.v - 0.5, [W, H, D] = this.dims;
      const p = ax === 'xy' ? [a, b, i] : ax === 'xz' ? [a, i, b] : [i, b, a];
      if (p[0] < -0.5 || p[1] < -0.5 || p[2] < -0.5 || p[0] > W - 0.5 || p[1] > H - 0.5 || p[2] > D - 0.5) return null;
      if (isProjected(this, ax) && ax === 'xy') {
        const r = this.roiBox(), c = r.full ? TracePath.depthCandidates(C, p) : TracePath.depthCandidates(C, p, 3, 0.25, 6, r.z0, r.z0 + r.d); // the projection's Z range
        if (c.length) return c;
      } else if (isProjected(this, ax)) {
        // an Ortho side pane's projection (XZ along Y, YZ along X): the brightest place along that depth, inside the
        // clipping box (3 × 3 around the click), then snapped as on a slice
        const k = ax === 'xz' ? 1 : 0, r = this.roiBox(), lo = k ? r.y0 : r.x0, hi = lo + (k ? r.h : r.w), P = W * H, q = p.map(Math.round);
        let best = -Infinity, bk = q[k];
        for (let t = lo; t < hi; t++) {
          q[k] = t;
          for (let d1 = -1; d1 <= 1; d1++) for (let d2 = -1; d2 <= 1; d2++) {
            const s = q.slice(), [i1, i2] = [0, 1, 2].filter((j) => j !== k);
            s[i1] += d1; s[i2] += d2;
            if (s[0] < 0 || s[1] < 0 || s[2] < 0 || s[0] >= W || s[1] >= H || s[2] >= D) continue;
            const val = C.at(s[2] * P + s[1] * W + s[0]);
            if (val > best) { best = val; bk = t; }
          }
        }
        p[k] = bk;
      }
      const slice = ax === 'xy' ? 2 : ax === 'xz' ? 1 : 0, r = [3, 3, 2];
      r[slice] = slice === 2 ? 2 : 6;
      return [TracePath.snap(C, p, r)];
    },
    /** µm point -> voxel. */
    traceVox(p) {
      const [W, H, D] = this.dims, sp = this.spacing, lim = [W, H, D];
      return p.map((v, i) => clampInt(v / sp[i], 0, lim[i] - 1));
    },
    /** Path through the image between voxel sets A and B (each one voxel or candidates); a straight line if the search finds nothing. */
    tracePathVox(A, B, img) {
      const C = this.tracePathCache(img);
      if (!C) return null;
      const sp = this.spacing, um = (q) => q.map((v, i) => v * sp[i]);
      return TracePath.findPath(C, A, B) || { pts: [um(A[0]), um(B[0])] };
    },
    /**
     * Path through the image between two points (µm). img: the channel to follow (default: the trace's). While a
     * Shift+click connects an axis to a junction (traceTraceClick sets _traceStraight), a straight stretch instead.
     */
    tracePathBetween(pa, pb, img) { return this._traceStraight ? this.traceStraightPath(pa, pb) : this.tracePathVox([this.traceVox(pa)], [this.traceVox(pb)], img); },
    /**
     * A straight stretch from pa to pb (µm), as a path like the image search gives: a point about every voxel, the
     * voxels it passes through and their intensity (traceImage), so erasing, splitting and stats treat it like any other.
     */
    traceStraightPath(pa, pb) {
      const sp = this.spacing, n = Math.max(1, Math.ceil(d3(pa, pb) / Math.min(...sp)));
      const pts = [];
      for (let i = 0; i <= n; i++) pts.push(pa.map((v, j) => v + ((pb[j] - v) * i) / n));
      const [W, H] = this.dims, I = this.traceImage(), vox = [];
      for (const q of pts) { const [x, y, z] = this.traceVox(q), v = (z * H + y) * W + x; if (vox[vox.length - 1] !== v) vox.push(v); }
      let isum = 0;
      if (I && I.data) for (const v of vox) isum += I.data[v];
      return { pts, vox: Int32Array.from(vox), isum, icnt: vox.length };
    },
    /** Screen position of a µm point in a slice view. */
    traceScreenOf(view, p) {
      const [sx, sy, sz] = this.spacing, ax = view.axis;
      const m = ax === 'xy' ? [p[0] / sx, p[1] / sy] : ax === 'xz' ? [p[0] / sx, p[2] / sz] : [p[2] / sz, p[1] / sy];
      return view.toScreen(m[0] + 0.5, m[1] + 0.5);
    },
    /**
     * Trace tool click. at = { view, u, v, x, y } for a click in a slice view (null in 3D).
     * - On empty image: starts a trace, or adds the next stretch to the one being drawn.
     * - On a trace with nothing started: selects it, to extend it (then click a point) or join it (then click another trace).
     * - On another trace while drawing or with one selected: joins the two at their closest ends.
     */
    traceTraceClick(hit, ev = {}, at = null) {
      const t = this.trace;
      if (hit && hit.type === 'bridge') { const b = t.bridges[hit.id]; hit = b && t.edges[b.ea] && edgeShown(t, b.ea) ? { type: 'edge', id: b.ea } : null; }
      if (hit && ev.altKey && at) hit = null; // Alt: a point, even on top of another trace
      let tip = t.tip;
      // A loose axis end selected (clicked near it): a click on a junction or ladder end with a rail free, its partner's
      // loose end or another loose axis end joins it there, as while tracing that axis (2026-12-17, reported: with the
      // axis selected rather than being traced, a click on a junction of its own trace only kept it selected).
      if (tip && tip.kind === 'trace' && tip.near != null && tip.k > 0 && at && !ev.altKey) {
        const es = kEdgesAt(t, tip.near, tip.k), x = es.length === 1 ? axOf(t.edges[es[0]]) : null;
        if (x && !othersAt(t, tip.near, tip.k).size) tip = { kind: 'node', node: tip.near, k: tip.k, chain: tip.chain, own: es, fresh: false, ax: x, sid: tip.sid, fromSel: t.tip };
      }
      // a click on the last point (within 7 px) finishes
      const nearPx = (p) => { if (!at || !p) return false; const s = this.traceScreenOf(at.view, p); return Math.hypot(s[0] - at.x, s[1] - at.y) <= 7; };
      // Shift+click while a trace is being drawn or extended: the next stretch goes in a straight line to exactly where
      // the click is, for where the image search cannot find the way. No snapping to the image, and traces, ends and
      // suggestions under the click are passed over. A click on the last point still finishes.
      const straight = !!(tip && at && ev.shiftKey);
      if (straight) {
        // (from a node, after the joins below: a junction meant can lie next to the last point, as without Shift)
        if (tip.kind === 'point' && nearPx(tip.p)) return this.traceFinish();
        // Another trace's end still joins (in a straight line, below), as a plain click near it does; the trace being
        // drawn or extended, and the middle of any trace, are passed over (2026-12-17: Shift used to pass over all).
        if (hit && ((tip.kind === 'node' && tip.own.length && traceOf(t, tip.own[tip.own.length - 1]).edges.has(hit.id)) || (tip.kind === 'trace' && tip.edges.includes(hit.id)))) hit = null;
      }
      // A junction (a split, where axes pair up again, or where an axis joined a ladder) with a strand still to trace:
      // a click on it starts that strand, whatever trace lies nearest the click.
      if (!tip && at && !ev.altKey && !ev.shiftKey) {
        let best = null;
        for (const n of this.traceJunctionNodes()) {
          const s = this.traceScreenOf(at.view, t.nodes[n]), d = Math.hypot(s[0] - at.x, s[1] - at.y);
          if (d <= 9 && (!best || d < best.d)) best = { n, d };
        }
        const o = best && startsAt(t, best.n).find((x) => isShown(t, x.k));
        // not when an end of the trace under the click lies closer to it (that end is what was clicked)
        let closer = false;
        if (o && hit && hit.type === 'edge') for (const n of traceOf(t, hit.id).ends) { if (n === best.n) continue; const s = this.traceScreenOf(at.view, t.nodes[n]); if (Math.hypot(s[0] - at.x, s[1] - at.y) < best.d) { closer = true; break; } }
        if (o && !closer) return this.traceStartAxis(best.n, o.k, o.x);
      }
      // The joins below (an axis onto a junction or ladder end, its partner's loose end, another loose axis end; a ladder
      // onto a loose axis end) are made with Shift too: Shift then only makes the stretch there straight (2026-12-17,
      // requested: a Shift+click on a junction left the axis loose beside it).
      const joinStraight = (f) => { this._traceStraight = straight; try { return f(); } finally { this._traceStraight = false; } };
      if (tip && tip.kind === 'node' && at) {
        const pxTo = (p) => { const s = this.traceScreenOf(at.view, p); return Math.hypot(s[0] - at.x, s[1] - at.y); };
        // Tracing an unpaired axis: a click on its partner's loose end pairs the two up again there (as F does); a click
        // on a ladder end with this rail free (this chromosome's synapsed part after the axes pair up again, or another
        // chromosome's ladder) ends the axis there. Checked first: a click on its own trace would place a point, and one
        // near the axis's last point would finish it, even where that point lies next to the ladder end meant.
        if (tip.ax && at) {
          const f = tipFork(t, tip.k, tip.node, tip.ax), m = f != null ? walkAxis(t, tip.k, f, otherAx(tip.ax)).node : null;
          let best = m != null && m !== f && m !== tip.node && pxTo(t.nodes[m]) <= 9 ? { n: m, d: pxTo(t.nodes[m]), partner: true } : null;
          const sc = new Map();
          t.edges.forEach((e, i) => { const c = t.edgeChrom[i]; if (c > 0 && !axOf(e) && isShown(t, c)) for (const n of [e.a, e.b]) { const key = n + '|' + c; sc.set(key, (sc.get(key) || 0) + 1); } });
          for (const [key, cnt] of sc) {
            if (cnt !== 1) continue;
            const [n, c] = key.split('|').map(Number);
            if (n === tip.node) continue;
            const d = pxTo(t.nodes[n]) - (c === tip.k ? 0.5 : 0);
            if (d > 9 || (best && d >= best.d)) continue;
            // its own chromosome: rail ax free there (or the other one, if this axis may still be called that); another: a rail free
            const rs = railsAt(t, n, c);
            if (c === tip.k ? rs.has(tip.ax) && (rs.size >= 2 || !canRelabel(t, tip.k, tip.node, tip.ax)) : rs.size >= 2) continue;
            best = { n, d };
          }
          // the loose end of another unpaired axis of this chromosome in the same trace (its partner's is above)
          const e0 = tip.own.length ? tip.own[tip.own.length - 1] : kEdgesAt(t, tip.node, tip.k)[0];
          if (e0 != null) for (const n of looseAxisEnds(t, traceOf(t, e0), tip.k)) {
            if (n === tip.node || n === m) continue;
            const d = pxTo(t.nodes[n]);
            if (d <= 9 && (!best || d < best.d)) best = { n, d, meet: true };
          }
          if (best && best.d < pxTo(t.nodes[tip.node])) {
            const from = { n: tip.node, k: tip.k, x: tip.ax, own: tip.own, chain: tip.chain, sid: tip.sid };
            if (tip.fromSel) t.tip = Object.assign({}, tip, { fromSel: undefined }); // the selected axis end is now the axis being traced
            return joinStraight(() => (best.partner ? this.traceSplit() : best.meet ? this.traceAxisMeet(from, best.n) : this.traceAxisTo(from, best.n)));
          }
        }
        // Tracing a synapsed stretch: a click on the loose end of an unpaired axis of the same trace (an inversion loop
        // closing; the part after a bubble): the ladder runs up to there, and that axis joins it as its rail. Checked
        // before clicks on its own trace, which place points.
        if (!tip.ax && at && tip.k > 0 && tip.own.length) {
          let best = null;
          for (const n of looseAxisEnds(t, traceOf(t, tip.own[tip.own.length - 1]), tip.k)) {
            if (n === tip.node) continue;
            const d = pxTo(t.nodes[n]);
            if (d <= 9 && (!best || d < best.d)) best = { n, d };
          }
          if (best && best.d < pxTo(t.nodes[tip.node])) return joinStraight(() => this.traceLadderTo(tip, best.n));
        }
        if (straight && !tip.fromSel && nearPx(t.nodes[tip.node])) return this.traceFinish();
      }
      if (tip && tip.fromSel) tip = tip.fromSel; // no join: the selected trace stays what it was
      if (tip && tip.kind === 'node' && !straight) {
        // a click on the last point finishes; on the junction an axis is about to start from, it just says so
        if (nearPx(t.nodes[tip.node])) {
          if (tip.ax && isFork(t, tip.node, tip.k)) return this.toast(`Click along axis ${tip.ax} of chromosome ${tip.k} to trace it from here (Esc: not now)`);
          return this.traceFinish();
        }
        // the trace being drawn (and the trace it extends) can double back past itself: clicks on it place points
        if (hit && tip.own.length && traceOf(t, tip.own[tip.own.length - 1]).edges.has(hit.id)) { if (!at) return this.traceFinish(); hit = null; }
      }
      if (tip && tip.kind === 'point' && nearPx(tip.p)) return this.traceFinish();
      // In a slice view a click counts as a click on a trace only near one of its ends (that is where it is
      // extended or joined anyway); elsewhere it places a point, as in SNT. Otherwise clicking along a
      // chromosome that the automatic trace already covers joined whole automatic pieces, wrong stretches
      // included (1805: 43–86% of the result on the hand trace, against 93–100% now). Shift+click selects a
      // trace anywhere along it (with nothing in progress; while drawing, Shift+click is a straight stretch).
      if (hit && at && (!ev.shiftKey || straight)) {
        const T0 = traceOf(t, hit.id);
        if (!T0.ends.some((n) => { const s = this.traceScreenOf(at.view, t.nodes[n]); return Math.hypot(s[0] - at.x, s[1] - at.y) <= 8; })) hit = null;
      }
      // a click on a suggestion (not on another trace's end) takes it up to there; Alt+click still places a point
      if (!hit && at && !ev.altKey && !straight) {
        const sa = this.traceSuggestAt(at);
        if (sa && sa.s >= 0.3) { this.traceSuggestAccept(sa.i + 1, sa.s); return; }
      }
      if (hit) {
        const T = traceOf(t, hit.id);
        if (!tip) { // select this trace: the next click extends it or joins it to another
          // the end clicked near (suggestions go on from there)
          let near = null;
          if (at) { let bd = Infinity; for (const n of T.ends) { const s = this.traceScreenOf(at.view, t.nodes[n]), d = Math.hypot(s[0] - at.x, s[1] - at.y); if (d < bd) { bd = d; near = n; } } }
          const chain = t.edgeChain ? t.edgeChain[hit.id] : null;
          // a junction with a strand still to trace (of this trace, or of the one this axis joined): start that strand
          const o = near != null ? startsAt(t, near).sort((p, q) => (p.k === T.k ? -1 : q.k === T.k ? 1 : 0))[0] : null;
          if (o) return this.traceStartAxis(near, o.k, o.x);
          t.tip = { kind: 'trace', edges: [...T.edges], ends: T.ends, near, k: T.k, chain, sid: ++tipSid };
          t.sel = null;
          this.selectedLabel = T.k;
          if (near != null && isFork(t, near, T.k)) this.toast('Both axes already leave this split. Click a point to go on from the nearest end, or near another trace\'s end to join it.');
          this.ui.refreshTraceSelection(); this.requestRender();
          this.traceSuggestSoon();
          return;
        }
        // clicked again (e.g. further along a piece just joined on): it stays selected; Esc or a right-click lets go.
        // But with an unpaired axis's end (or a junction's open rail) selected, a click on another loose axis end of the
        // same trace joins them (two pieces of one chromosome already joined on their other side).
        if (tip.kind === 'trace' && tip.edges.includes(hit.id)) {
          const g = tip.near != null && tip.k > 0 && at ? goOnAt(t, tip.near, tip.k) : null;
          if (g && g.ok && g.x) {
            let best = null;
            for (const n of looseAxisEnds(t, traceOf(t, hit.id), tip.k)) {
              if (n === tip.near) continue;
              const s = this.traceScreenOf(at.view, t.nodes[n]), d = Math.hypot(s[0] - at.x, s[1] - at.y);
              if (d <= 9 && (!best || d < best.d)) best = { n, d };
            }
            if (best) return this.traceAxisMeet({ n: tip.near, k: tip.k, x: g.x, own: kEdgesAt(t, tip.near, tip.k).slice(0, 1), chain: tip.chain, sid: tip.sid }, best.n);
          }
          this.ui.refreshTraceSelection(); this.requestRender(); return;
        }
        // the end clicked near: an unpaired axis joins that end (other joins take the closest ends)
        let near = null;
        if (at) { let bd = Infinity; for (const n of T.ends) { const s = this.traceScreenOf(at.view, t.nodes[n]), d = Math.hypot(s[0] - at.x, s[1] - at.y); if (d < bd) { bd = d; near = n; } } }
        joinStraight(() => this.traceJoin(T, hit.id, near));
        return;
      }
      if (!at) {
        if (!tip) this.traceSelect(null);
        this.toast('Place points in a slice view (Slice or Ortho). In 3D you can click a trace and then another to join them.');
        return;
      }
      // an unpaired axis follows the axis channel (picked under "Axes on"); everything else the SC channel
      const at0 = this.traceTipAt(), img = this.traceImageFor(at0 && at0.x);
      const cands = this.traceClickVoxels(at, img);
      if (!cands) return;
      const sp = this.spacing, deep = cands.length > 1;
      let p = cands[0].map((x, i) => x * sp[i]);
      // the click has no depth of its own: on the XY max projection (Slice) or an Ortho pane's projection; dk: that depth's axis
      const dk = at.view.axis === 'xy' ? 2 : at.view.axis === 'xz' ? 1 : 0;
      const flatZ = deep || (straight && isProjected(this, at.view.axis));
      if (straight) { // exactly the clicked position in the plane; its depth below
        const v = at.view, a = at.u - 0.5, b = at.v - 0.5, i = v.index;
        p = (v.axis === 'xy' ? [a, b, i] : v.axis === 'xz' ? [a, i, b] : [i, b, a]).map((x, j) => x * sp[j]);
      }
      if (!tip) { t.tip = { kind: 'point', p, src: cands, k: Math.max(0, t.active), sid: ++tipSid }; t.sel = null; this.ui.refreshTraceSelection(); this.requestRender(); return; }
      let src, from = null, k = tip.k, chain = tip.chain != null ? tip.chain : null, own = [], fresh = true, ax = null;
      if (tip.kind === 'point') { src = tip.src || [this.traceVox(tip.p)]; if (tip.node != null) from = tip.node; }
      else if (tip.kind === 'trace') { // extend from the selected trace's end nearest to the click (in XY when its depth is open)
        const dist = (q) => (flatZ ? Math.hypot(...[0, 1, 2].filter((j) => j !== dk).map((j) => q[j] - p[j])) : d3(q, p));
        // not from a split whose two axes are both traced already
        from = tip.ends.filter((n) => goOnAt(t, n, k).ok).reduce((b, n) => (b == null || dist(t.nodes[n]) < dist(t.nodes[b]) ? n : b), null);
        if (from == null) return this.toast('Both axes already leave this split: click near an end to go on from there');
        src = [this.traceVox(t.nodes[from])]; fresh = false;
        ax = goOnAt(t, from, k).x; // an axis end goes on as that axis; a split as the axis it has not got yet
      } else { from = tip.node; src = [this.traceVox(t.nodes[from])]; own = tip.own; fresh = tip.fresh; ax = tip.ax || null; }
      let G;
      if (straight) {
        const pa = from != null ? t.nodes[from] : tip.p;
        // On a max projection the click has no depth: of the bright layers under it, the one nearest the start's
        // depth (the start's own depth if there is none). In a slice it is the slice's.
        if (flatZ) {
          const zs = cands.map((c) => c[dk] * sp[dk]);
          p[dk] = zs.length ? zs.reduce((b, z) => (Math.abs(z - pa[dk]) < Math.abs(b - pa[dk]) ? z : b)) : pa[dk];
        }
        G = this.traceStraightPath(pa, p);
      } else G = this.tracePathVox(src, cands, img);
      if (!G) return;
      this.traceSnapshot();
      if (from == null) from = newNode(t, G.pts[0]);
      const nb = newNode(t, G.pts[G.pts.length - 1]);
      const E = addEdge(t, from, nb, G, k, chain, ax);
      // The first stretch of an axis leaving a split whose other rail is still free: which axis is a and which b is open
      // there, so it takes the letter of the rail on the side it leaves from. The ladder keeps its colours (before, it
      // could swap them), and the axis does not cross over its end. The other axis then gets the other letter.
      if (ax && k > 0 && kindsAt(t, from, k).s === 1 && railsAt(t, from, k).size === 1 && kEdgesAt(t, from, k).filter((i) => axOf(t.edges[i])).length === 1) {
        const y = this.traceRailLetter(E, from);
        if (y && y !== ax) { t.edges[E] = Object.assign({}, t.edges[E], { ax: y }); ax = y; }
      }
      if (chain == null && t.edgeChain) chain = t.edgeChain[E];
      t.tip = { kind: 'node', node: nb, k, chain, own: [...own, E], fresh, sid: tip.sid, ax };
      t.sel = null;
      this.selectedLabel = k;
      if (this.traceReveal(k)) this.displayVersion++;
      this.traceChanged();
    },
    /** Join the trace being drawn (or the selected trace) to trace T at their closest ends, along the image. */
    traceJoin(T, hitId, nearB = null) {
      const t = this.trace, tip = t.tip;
      let froms, A, fresh, kA = tip.k;
      // ends to join from and to: ends, and splits with an axis still to trace (not splits whose two axes are both traced)
      const usable = (n, k) => !(k > 0) || goOnAt(t, n, k).ok;
      if (tip.kind === 'trace') { froms = tip.ends.filter((n) => usable(n, kA)).map((n) => [n, t.nodes[n]]); A = tip.edges; fresh = false; }
      else if (tip.kind === 'node') { froms = [[tip.node, t.nodes[tip.node]]]; fresh = tip.fresh; A = fresh ? tip.own : [...traceOf(t, tip.own[tip.own.length - 1]).edges]; }
      else { froms = [[tip.node != null ? tip.node : null, tip.p]]; A = []; fresh = true; } // a start on a joined axis end keeps that node
      const tEnds = T.ends.filter((n) => usable(n, T.k));
      let best = null;
      for (const [na, pa] of froms) for (const nb of tEnds) { const d = d3(pa, t.nodes[nb]); if (na !== nb && (!best || d < best.d)) best = { na, pa, nb, d }; }
      if (!best) { this.toast(tEnds.length ? 'Those two are already joined there' : 'Both axes already leave that split: join at an end instead'); return; }
      // Unpaired axes. An axis of one chromosome reaching the end of another chromosome's trace is joined to it there
      // (a partner switch), not merged with it: each keeps its number. That works both ways round: from the axis end
      // to the other trace, or from a synapsed end to another chromosome's loose axis.
      // an axis joins the end of the other trace that was clicked near (not just the closest one)
      const axisFrom = (na) => (!(kA > 0) || na == null ? null : tip.kind === 'node' ? tip.ax || null : goOnAt(t, na, kA).x);
      const axisTo = (nb) => (T.k > 0 ? goOnAt(t, nb, T.k).x : null);
      // (also between two pieces of one chromosome: which loose axis meets which matters as much there)
      if (nearB != null && tEnds.includes(nearB)) {
        const alt = froms.filter(([na]) => na !== nearB && (axisFrom(na) || axisTo(nearB)));
        // the end of the selected trace that was clicked when selecting it, if it is one of them
        const pref = tip.kind === 'trace' && tip.near != null ? alt.find(([na]) => na === tip.near) : null;
        if (alt.length) { const [na, pa] = pref || alt.reduce((b, f) => (d3(f[1], t.nodes[nearB]) < d3(b[1], t.nodes[nearB]) ? f : b)); best = { na, pa, nb: nearB, d: d3(pa, t.nodes[nearB]) }; }
      }
      const xA = axisFrom(best.na);
      const yB = axisTo(best.nb);
      if (xA && T.k !== kA) {
        const r = this.traceAxisJoin({ k: kA, x: xA, n: best.na }, { k: T.k, n: best.nb });
        if (!r) return;
        // then the partner axis, if it has not been traced yet
        const f = forkOf(t, kA, best.nb, xA), y = otherAx(xA), g = f != null ? goOnAt(t, f, kA) : null, left = !!(g && g.ok && g.x === y);
        t.tip = left ? { kind: 'node', node: f, k: kA, chain: tip.chain, own: [r.E], fresh: false, ax: y, sid: tip.sid } : null;
        this.toast(`Axis ${xA} of chromosome ${kA} now ends on ${T.k ? 'chromosome ' + T.k : 'that unassigned trace'}` + (r.r ? ` and goes on as its rail ${r.r}` : r.y ? ` (its axis ${r.y})` : '') + '.' +
          (left ? ` Now trace axis ${y} from the split (or Esc).` : '') + (r.r ? ' Select → "Swap rails" if it is the other one.' : '') + ' Ctrl+Z undoes.');
        this.selectedLabel = kA;
        this.traceChanged();
        return;
      }
      if (yB && kA > 0 && T.k !== kA) {
        const r = this.traceAxisJoin({ k: T.k, x: yB, n: best.nb }, { k: kA, n: best.na, src: best.na == null ? tip.src || [this.traceVox(tip.p)] : null });
        if (!r) return;
        // a trace just started there goes on from the join; one being drawn (or selected) is done at this end
        t.tip = tip.kind === 'point' ? { kind: 'point', p: t.nodes[r.nb].slice(), src: [this.traceVox(t.nodes[r.nb])], node: r.nb, k: kA, sid: tip.sid } : null;
        this.toast(`Axis ${yB} of chromosome ${T.k} now ends on chromosome ${kA}` + (r.r ? ` and goes on as its rail ${r.r}` : '') + '.' + (tip.kind === 'point' ? ` Click on along chromosome ${kA}.` : '') + ' Ctrl+Z undoes.');
        this.selectedLabel = kA;
        this.traceChanged();
        return;
      }
      // otherwise the two become one trace; a stretch joining an axis end continues that axis
      const cx = xA || yB || null;
      // Two pieces of one chromosome, each with its own axes: which is called a and which b was up to each piece. Where an
      // axis of this one goes on as the other letter there, the piece joined on swaps its letters to match.
      const swapT = kA > 0 && T.k === kA && xA && yB && xA !== yB;
      // from a start point clicked on a max projection, any of its candidate layers may start the join
      const img = this.traceImageFor(cx);
      const G = this._traceStraight ? this.traceStraightPath(best.pa, t.nodes[best.nb])
        : best.na == null && tip.src ? this.tracePathVox(tip.src, [this.traceVox(t.nodes[best.nb])], img) : this.tracePathBetween(best.pa, t.nodes[best.nb], img);
      if (!G) return;
      this.traceSnapshot();
      if (swapT) swapRails(t, T);
      const na = best.na != null ? best.na : newNode(t, G.pts[0]);
      // a stretch drawn from scratch up to an axis's end is more of that axis
      if (cx && fresh && !xA) for (const i of A) if (!axOf(t.edges[i])) t.edges[i] = Object.assign({}, t.edges[i], { ax: cx });
      // One trace now, so one chromosome: the active one (the ✎ row), whichever way round the two were joined
      // (2026-12-18, reported: a trace drawn from scratch used to take the number of the trace it joined, a selected one
      // kept its own). The active chromosome follows clicks, so it is the trace drawn, extended or selected, unless a
      // row was clicked since. An unassigned piece takes the other's number when the active one is neither of them (it
      // can be left over from before the piece was clicked); two unassigned pieces stay unassigned. Two pieces of one
      // chromosome keep its number.
      const kB = T.k, chainB = t.edgeChain ? t.edgeChain[hitId] : null;
      const act = this.traceDrawingNew() ? t.tip.k : t.active;
      const k = kA === kB ? kA : act > 0 && (act === kA || act === kB) ? act : !kA || !kB ? kA || kB : act > 0 ? act : kA;
      const movedA = kA !== k && A.length > 0, movedB = kB !== k;
      if (kA !== k) recolour(t, A, kA, k);
      if (movedB) recolour(t, T.edges, kB, k);
      const chain = tip.chain != null ? tip.chain : chainB;
      if (t.edgeChain && chain != null) { for (const i of A) t.edgeChain[i] = chain; for (const i of T.edges) t.edgeChain[i] = chain; }
      const E = addEdge(t, na, best.nb, G, k, chain, cx);
      // the joined trace stays selected, so clicking on along a chromosome keeps adding to it: the next piece
      // clicked joins at its closest end, a click on empty image extends it (Esc or a right-click finishes)
      const J = traceOf(t, E);
      // suggestions go on from the far end of the trace just joined on
      const farEnds = T.ends.filter((n) => n !== best.nb && J.ends.includes(n));
      t.tip = { kind: 'trace', edges: [...J.edges], ends: J.ends, near: farEnds.length === 1 ? farEnds[0] : null, k: J.k, chain: t.edgeChain ? t.edgeChain[E] : null, sid: tip.sid };
      t.sel = null;
      this.selectedLabel = k;
      if (this.traceReveal(k)) this.displayVersion++;
      const name = (c) => (c ? 'chromosome ' + c : 'unassigned');
      const moved = [movedA ? `${tip.kind === 'trace' ? 'the trace you clicked first' : 'your trace'} (${name(kA)})` : null, movedB ? `the trace you joined (${name(kB)})` : null].filter(Boolean);
      this.toast(`Joined along ${fmtNum(t.edges[E].length)} µm of image` + (moved.length ? ` — ${moved.join(' and ')} ${moved.length > 1 ? 'are' : 'is'} now ${name(k)}${k === act ? ', the active one' : ''}` : '') +
        (swapT ? ` — as axis ${xA}: the piece you joined swapped its axes a and b to match` : '') + '. Ctrl+Z undoes.');
      this.traceChanged();
    },
    // ---------------------------------------------------------------- splits: unpaired axes (F, Tab)
    /** Nodes where a shown chromosome's synapsed end meets an unpaired axis (splits, re-pairs, joined ladders). */
    traceJunctionNodes() {
      const t = this.trace, out = new Set();
      t.edges.forEach((e, i) => {
        if (!axOf(e)) return;
        for (const n of [e.a, e.b]) {
          if (out.has(n)) continue;
          for (const k of [t.edgeChrom[i], ...othersAt(t, n, t.edgeChrom[i])]) if (k > 0 && isShown(t, k) && isFork(t, n, k)) { out.add(n); break; }
        }
      });
      return out;
    },
    /**
     * The letter of the rail that the ladder ending at node n has on the side that axis segment E heads to from there, as
     * its sides are decided for every view (looking down z, traceSideProj) with E's own pull on them left out; null if
     * there is none to tell. A fresh
     * split's first axis, or an axis joining another chromosome's ladder with both rails free, takes that letter: the
     * ladder then keeps its colours, and the axis leaves from its own rail.
     */
    traceRailLetter(E, n) {
      const t = this.trace, e = t.edges[E];
      if (!e || !t.nodes[n]) return null;
      const lines = this.traceLines();
      if (!lines.junctions) return null;
      traceAttach(lines.junctions, SIDE_PROJ); // where every view's sides are decided (traceSideProj)
      const J = lines.junctions.find((j) => j.p === t.nodes[n]), y = J && J.members.find((m) => m.L.pts === e.pts);
      if (!y || !y.geo) return null;
      const c = J.scL.chain, vote = (c ? c.vote : J.scL._vote) - (y.contrib || 0);
      return y.geo * (J.scL.rev ? -1 : 1) === (vote < 0 ? -1 : 1) ? 'a' : 'b';
    },
    /** Start tracing unpaired axis x of chromosome k from junction node n (the strand a split or a joined ladder still lacks). */
    traceStartAxis(n, k, x) {
      const t = this.trace;
      const own = kEdgesAt(t, n, k).slice(0, 1), chain = t.edgeChain && own.length ? t.edgeChain[own[0]] : null;
      t.tip = { kind: 'node', node: n, k, chain, own, fresh: false, ax: x, sid: ++tipSid };
      t.sel = null;
      this.selectedLabel = k;
      this.toast(`Tracing axis ${x} of chromosome ${k} from here: click along it, or near another trace's end to join it there (Esc: not now)`);
      this.ui.refreshTrace(); this.requestRender();
    },
    /** Where the trace in progress goes on from: { n: node, k, x: its axis ('a' / 'b', null if synapsed) }, or null. */
    traceTipAt() {
      const t = this.trace, tp = t && t.tip;
      if (!tp || this.tool !== 'trace' || t.clickMode !== 'trace') return null;
      if (tp.kind === 'node') return { n: tp.node, k: tp.k, x: tp.ax || null };
      if (tp.kind === 'trace' && tp.near != null) { const g = goOnAt(t, tp.near, tp.k); return g.ok ? { n: tp.near, k: tp.k, x: g.x } : null; }
      return null;
    },
    /**
     * Join an unpaired axis (chromosome from.k, axis from.x, ending at node from.n) to the end of another chromosome's
     * trace (to.k at node to.n; or, with to.src, to a point not traced yet), along the axis channel. On a synapsed end
     * the axis goes on as one of its rails, the one no other axis has taken there (a first). Returns { E, nb, r, y }.
     */
    traceAxisJoin(from, to) {
      const t = this.trace;
      const y = to.n != null && to.k > 0 ? endAx(t, to.n, to.k) : null;
      let r = null, free = false;
      if (!y) {
        // rails already taken at that end: by other axes joined there, and (at a split) by the trace's own axes
        const taken = new Set();
        if (to.n != null) t.edges.forEach((e, i) => { if ((e.a === to.n || e.b === to.n) && axOf(e)) { if (e.to && e.to.n === to.n) taken.add(e.to.r); else if (to.k > 0 && inK(t, i, to.k)) taken.add(e.ax); } });
        if (taken.size >= 2) { this.toast(`Both rails of ${to.k ? 'chromosome ' + to.k : 'that trace'} already go on as other axes there`, 'warn'); return null; }
        r = taken.has('a') ? 'b' : 'a';
        free = !taken.size;
      }
      const G = this._traceStraight && to.n != null ? this.traceStraightPath(t.nodes[from.n], t.nodes[to.n])
        : this.tracePathVox([this.traceVox(t.nodes[from.n])], to.n != null ? [this.traceVox(t.nodes[to.n])] : to.src, this.traceImageFor(from.x));
      if (!G) return null;
      this.traceSnapshot();
      const nb = to.n != null ? to.n : newNode(t, G.pts[G.pts.length - 1]);
      const at = kEdgesAt(t, from.n, from.k)[0], chain = t.edgeChain && at != null ? t.edgeChain[at] : null;
      const E = addEdge(t, from.n, nb, G, from.k, chain, from.x);
      if (r) t.edges[E].to = { n: nb, r };
      // both rails free there: it joins as the one on the side it comes from (that ladder keeps its colours)
      if (r && free && to.k > 0) { const q = this.traceRailLetter(E, nb); if (q && q !== r) { r = q; t.edges[E].to = { n: nb, r }; } }
      if (this.traceReveal(from.k)) this.displayVersion++;
      return { E, nb, r, y };
    },
    /**
     * F while tracing: split the trace where its two axes part (from here clicks trace axis a; Tab: axis b). While
     * tracing an axis: pair it up again with its partner (the trace then goes on synapsed from where they meet); where it
     * cannot (its partner is not traced, or ended where this axis has no place), it synapses again here with a new
     * partner, as Shift+F (here = true) always does.
     */
    traceSplit(here = false) {
      const t = this.trace, tp = t && t.tip;
      if (!t || this.tool !== 'trace' || t.clickMode !== 'trace') return this.toast('Split works with the Trace tool (Edit traces → Trace): trace up to where the two axes part, then press F');
      const at = this.traceTipAt();
      if (!at) return this.toast('Trace up to where the two axes part (or click near a trace\'s end), then press F to split it there');
      if (!(at.k > 0)) return this.toast('Give this trace a chromosome number first (click its row in the table, or keys 1–9 before you start): a chromosome\'s trace splits into its two axes', 'warn');
      let own = tp.kind === 'node' && tp.own.length ? tp.own : kEdgesAt(t, at.n, at.k).slice(0, 1);
      const chain = tp.chain != null ? tp.chain : null, k = at.k;
      if (!own.length) return this.toast('Trace a stretch first, then press F where the two axes part');
      const axisImg = this.traceAxisImage();
      if (!at.x) {
        // F again right after an axis synapsed again (before anything synapsed is traced from there): back to that axis
        if (tp.kind === 'node' && tp.resyn && tp.node === at.n && !kindsAt(t, at.n, k).s) {
          t.tip = Object.assign({}, tp, { ax: tp.resyn, resyn: null });
          this.toast(`Back to tracing axis ${tp.resyn} of chromosome ${k}`);
          this.ui.refreshTrace(); this.requestRender();
          return;
        }
        t.tip = { kind: 'node', node: at.n, k, chain, own, fresh: false, ax: 'a', sid: tp.sid };
        this.toast(`Split: clicks now trace one axis of chromosome ${k}` + (axisImg ? ` on ${axisImg.name}` : ' (pick its channel, e.g. ASY1, under "Axes on")') +
          ' (it takes the letter, a or b, of the rail it leaves from). Tab: the other axis · F where the two meet again: they pair up · a click near another trace\'s end: the axis joins it there.', axisImg ? null : 'warn');
        this.ui.refreshTrace(); this.requestRender();
        return;
      }
      const f = tipFork(t, k, at.n, at.x), y = otherAx(at.x), from = { n: at.n, k, x: at.x, own, chain, sid: tp.sid };
      const m = f != null ? walkAxis(t, k, f, y).node : null;
      if (f != null && at.n === f) { // nothing traced on this axis yet
        if (m === f && !railsAt(t, f, k).has(y)) { // F twice at the split: no split after all
          t.tip = { kind: 'node', node: at.n, k, chain, own, fresh: false, ax: null, sid: tp.sid };
          this.toast('No split: tracing goes on synapsed');
          this.ui.refreshTrace(); this.requestRender();
          return;
        }
        if (m === f) return this.toast(`Rail ${y} of chromosome ${k} goes on as another chromosome's axis here: trace axis ${at.x} first`);
        return this.traceAxisTo(from, m);
      }
      // F: where the partner ends (its loose end, a synapsed part of this chromosome it already reached, another
      // chromosome's ladder it joined), this axis goes too, where it can. Shift+F, or where it cannot: it synapses again
      // here with a new partner (an inversion loop; a partner switch within the chromosome).
      if (!here && m != null && m !== f && this.traceAxisTo(from, m, { quiet: true })) return;
      return this.traceResynapse(from, f != null && m === f && !railsAt(t, f, k).has(y));
    },
    /**
     * The unpaired axis being traced (from: { n: its end, k, x, own, chain, sid }) synapses again at its end, with a new
     * partner: clicks trace the chromosome synapsed from there, and its other rail there is left for another axis to join
     * (its partner from the split, the other homologue coming back round an inversion loop, another chromosome's axis).
     * partnerLeft: the partner from its split is still to trace.
     */
    traceResynapse(from, partnerLeft = false) {
      const t = this.trace, { k, x } = from, y = otherAx(x);
      t.tip = { kind: 'node', node: from.n, k, chain: from.chain, own: from.own, fresh: false, ax: null, sid: from.sid, resyn: x };
      this.toast(`Axis ${x} of chromosome ${k} synapses again here, with a new partner: clicks trace it synapsed from here. Its rail ${y} here is left for another axis to join` +
        (partnerLeft ? ` (axis ${y} from the split is still to trace: click the split)` : '') + '. F again: back to the axis.');
      this.ui.refreshTrace(); this.requestRender();
    },
    /**
     * The unpaired axis being traced (from: { n, k, x, own, chain, sid }) reaches node n, the loose end of another unpaired
     * axis of the same trace. The same letter: they are one axis (the same homologue), joined along the axis channel.
     * The other letter: two homologues meet, so they pair up there and the trace goes on synapsed (as at its partner's end).
     */
    traceAxisMeet(from, n) {
      const t = this.trace, { k, x } = from;
      if (endAx(t, n, k) !== x) return this.traceAxisTo(from, n);
      const f = tipFork(t, k, from.n, x);
      const G = this.tracePathBetween(t.nodes[from.n], t.nodes[n], this.traceImageFor(x));
      if (!G) return false;
      this.traceSnapshot();
      const E = addEdge(t, from.n, n, G, k, from.chain, x);
      // then its partner from the split, if that is not traced yet
      const g = f != null && f !== from.n ? goOnAt(t, f, k) : null;
      t.tip = g && g.ok && g.x === otherAx(x) ? { kind: 'node', node: f, k, chain: from.chain, own: [...from.own, E], fresh: false, ax: g.x, sid: from.sid } : null;
      t.sel = null;
      this.selectedLabel = k;
      if (this.traceReveal(k)) this.displayVersion++;
      this.toast(`Axis ${x} of chromosome ${k} now runs on into the other piece of axis ${x} there.` + (t.tip ? ` Now trace axis ${t.tip.ax} from the split (or Esc).` : '') + ' Ctrl+Z undoes.');
      this.traceChanged();
      return true;
    },
    /**
     * Tracing a synapsed stretch (tip), the click went to node n: the loose end of an unpaired axis of the same trace. The
     * ladder runs up to there and that axis joins it as its rail; tracing goes on with the other rail's axis from there.
     */
    traceLadderTo(tip, n) {
      const t = this.trace, k = tip.k, y = endAx(t, n, k), x = otherAx(y);
      const G = this.tracePathBetween(t.nodes[tip.node], t.nodes[n], this.traceImageFor(null));
      if (!G) return;
      this.traceSnapshot();
      const E = addEdge(t, tip.node, n, G, k, tip.chain, null);
      t.tip = { kind: 'node', node: n, k, chain: tip.chain, own: [...tip.own, E], fresh: false, ax: x, sid: tip.sid };
      t.sel = null;
      this.selectedLabel = k;
      if (this.traceReveal(k)) this.displayVersion++;
      this.toast(`The synapsed stretch now runs up to the end of axis ${y} of chromosome ${k}, which goes on from it as rail ${y}. Now trace axis ${x} from here (or Esc). Ctrl+Z undoes.`);
      this.traceChanged();
    },
    /**
     * After axis x of chromosome k has ended at node n: a tip to go on with its partner from the split they came from,
     * if the partner has not been traced from there yet; else null.
     */
    traceNextAxisTip(k, n, x, own, chain, sid) {
      const t = this.trace, f = forkOf(t, k, n, x), g = f != null ? goOnAt(t, f, k) : null;
      return g && g.ok && g.x === otherAx(x) ? { kind: 'node', node: f, k, chain, own: own && own.length ? own : kEdgesAt(t, f, k).slice(0, 1), fresh: false, ax: g.x, sid } : null;
    },
    /**
     * The unpaired axis being traced (from: { n: its end, k, x, own, chain, sid }) goes to node n, along the axis
     * channel, and ends there:
     * - its partner's loose end: the two pair up there, and clicks go on tracing the chromosome synapsed from it;
     * - a synapsed end of its own chromosome with rail x free (the part after the axes pair up again, the far end of an
     *   inversion loop): it is done. With rail x taken there but the other free, while this axis may still be called the
     *   other one (its partner from the split is not traced), it becomes that axis;
     * - another chromosome's ladder end with a rail free (its partner joined that ladder too): it joins as that rail.
     * Returns true if it did; false (with a warning, unless opts.quiet) if the axis has no place there.
     */
    traceAxisTo(from, n, opts = {}) {
      const t = this.trace, { k } = from, others = [...othersAt(t, n, k)];
      let x = from.x;
      const no = (s) => { if (!opts.quiet) this.toast(s, 'warn'); return false; };
      const c = kindsAt(t, n, k);
      // another chromosome's ladder end there (and no synapsed part of this one)
      const L = c.s ? null : others.find((l) => kindsAt(t, n, l).s === 1);
      if (L != null) {
        if (railsAt(t, n, L).size >= 2) return no(`Both rails of chromosome ${L} there already go on as other axes, so axis ${x} cannot join there`);
        const r = this.traceAxisJoin({ k, x, n: from.n }, { k: L, n });
        if (!r) return false;
        t.tip = this.traceNextAxisTip(k, n, x, [r.E], from.chain, from.sid);
        this.toast(`Axis ${x} of chromosome ${k} now ends on chromosome ${L}` + (r.r ? ` and goes on as its rail ${r.r}` : '') + '.' + (t.tip ? ` Now trace axis ${t.tip.ax} from the split (or Esc).` : '') + ' Ctrl+Z undoes.');
        this.traceChanged();
        return true;
      }
      const swap = !!(c.s && railsAt(t, n, k).has(x));
      if (swap && (railsAt(t, n, k).size >= 2 || !canRelabel(t, k, from.n, x))) return no(`Axis ${x} already goes on from there`);
      if (!c.s && others.length) return no(`That end is joined to another chromosome's trace already`);
      let own = from.own, changed = false;
      if (n !== from.n || swap) {
        const G = n !== from.n ? this.tracePathBetween(t.nodes[from.n], t.nodes[n], this.traceImageFor(x)) : null;
        if (n !== from.n && !G) return false;
        this.traceSnapshot();
        // rail x is taken there and this axis is free to be the other one: it is (back to its split)
        if (swap) { relabelAxis(t, k, from.n, x); x = otherAx(x); }
        if (G) own = [...own, addEdge(t, from.n, n, G, k, from.chain, x)];
        changed = true;
      }
      const renamed = swap ? ` It is axis ${x}: rail ${otherAx(x)} there was taken.` : '';
      if (c.s) { // a synapsed part already goes on from there: this axis is done; then its partner, if not traced yet
        t.tip = this.traceNextAxisTip(k, n, x, own, from.chain, from.sid);
        const both = railsAt(t, n, k).size >= 2;
        this.toast(`Axis ${x} of chromosome ${k} pairs up again here` + (both ? ' (both rails are joined here now).' : `; rail ${otherAx(x)} here is still open.`) + renamed +
          (t.tip ? ` Now trace axis ${t.tip.ax} from the split (or Esc).` : '') + ' Ctrl+Z undoes.');
      } else { // its partner's loose end: they pair up there, and the trace goes on synapsed
        t.tip = { kind: 'node', node: n, k, chain: from.chain, own, fresh: false, ax: null, sid: from.sid };
        this.toast(`Axes a and b of chromosome ${k} pair up again here: clicks trace it synapsed from here`);
      }
      if (changed) this.traceChanged(); else { this.ui.refreshTrace(); this.requestRender(); }
      return true;
    },
    /** Tab while tracing an axis: go on with its partner (from its end, or from the split if it is not traced yet). False when there is nothing to switch. */
    traceSwitchAxis() {
      const t = this.trace, tp = t && t.tip, at = this.traceTipAt();
      if (!at || !at.x) return false;
      const k = at.k, f = tipFork(t, k, at.n, at.x), y = otherAx(at.x);
      if (f == null) { this.toast(`This axis of chromosome ${k} does not come from a split`); return true; }
      const m = walkAxis(t, k, f, y).node;
      if (m === f && railsAt(t, f, k).has(y)) { this.toast(`Rail ${y} of chromosome ${k} goes on as another chromosome's axis here, so there is no axis ${y} to trace`); return true; }
      if (m !== f && (othersAt(t, m, k).size || kEdgesAt(t, m, k).some((i) => !axOf(t.edges[i])))) { this.toast(`Axis ${y} of chromosome ${k} is finished: it ends on another trace or pairs up again`); return true; }
      const own = tp.kind === 'node' && tp.own.length ? tp.own : kEdgesAt(t, at.n, k).slice(0, 1);
      t.tip = { kind: 'node', node: m, k, chain: tp.chain, own, fresh: false, ax: y, sid: tp.sid };
      this.toast(`Tracing axis ${y} of chromosome ${k}` + (m === f ? ' from the split' : ' from its end'));
      this.ui.refreshTrace(); this.requestRender();
      return true;
    },
    /** Select mode: the selected axis segment ends on another trace as rail a or b of it: swap (with the axis on the other rail, if any). */
    traceSwapRail(i) {
      const t = this.trace, e = t && t.edges[i];
      if (!e || !e.to) return;
      this.traceSnapshot();
      const n = e.to.n, r = otherAx(e.to.r);
      t.edges.forEach((g, j) => { if (j !== i && g.to && g.to.n === n && g.to.r === r && axOf(g)) t.edges[j] = Object.assign({}, g, { to: { n, r: e.to.r } }); });
      t.edges[i] = Object.assign({}, e, { to: { n, r } });
      this.toast(`It now goes on as rail ${r}`);
      this.traceChanged();
    },
    /** Select mode: make the selected segment synapsed (x null) or unpaired axis x of its chromosome. */
    traceSetAxis(i, x) {
      const t = this.trace, e = t && t.edges[i];
      if (!e || axOf(e) === x) return;
      this.traceSnapshot();
      const o = Object.assign({}, e);
      if (x) o.ax = x; else { delete o.ax; delete o.to; }
      t.edges[i] = o;
      this.traceChanged();
    },
    // ---------------------------------------------------------------- suggestions while tracing (key 1–3)
    /**
     * Where the trace being drawn goes on from: its last point (or the end of a selected trace you clicked
     * near) and its last few µm (trail, ending there). Null for a start point alone or when not tracing.
     */
    traceTipEnd() {
      const t = this.trace, tp = t && t.tip;
      if (!tp || this.tool !== 'trace' || t.clickMode !== 'trace') return null;
      let node, own;
      if (tp.kind === 'node') { node = tp.node; own = traceOf(t, tp.own[tp.own.length - 1]).edges; }
      else if (tp.kind === 'trace' && tp.near != null) { node = tp.near; own = new Set(tp.edges); }
      else return null;
      if (!t.nodes[node]) return null;
      // the trace's last few µm, walking back from the end along its own segments
      const trail = [t.nodes[node]];
      let n = node, prev = -1, acc = 0;
      for (let guard = 0; guard < 50 && acc < 4; guard++) {
        let e = -1;
        for (const i of own) if (i !== prev && t.edges[i] && (t.edges[i].a === n || t.edges[i].b === n)) { e = i; break; }
        if (e < 0) break;
        const P = t.edges[e].a === n ? t.edges[e].pts : t.edges[e].pts.slice().reverse();
        for (let i = 1; i < P.length; i++) { acc += d3(P[i], P[i - 1]); trail.push(P[i]); }
        n = t.edges[e].a === n ? t.edges[e].b : t.edges[e].a; prev = e;
      }
      if (acc < 0.15) return null;
      return { node, T: trail[0], own, trail: trail.slice().reverse() };
    },
    /**
     * The reference the suggestions follow: an automatic trace of the whole image (or of the clipping box), as the tracer made it (later
     * edits do not change it). After "Trace chromosomes" it is that result; before it, the same tracing runs in
     * the background, on the channel Trace follows, with the tracing form's settings (a second worker: it
     * does not block anything else). Returns the reference when ready, else null (and starts it if needed).
     */
    traceEnsureRef() {
      const img = this.trace && this.traceImage();
      if (!img) return null;
      const part = this.roiPart();   // the same region as Trace chromosomes: the clipping box
      if (part === false) return null;
      const R = this.traceRef, key = roiKeyOf(part);
      if (R && R.data === img.data && R.roiKey === key) return R.status === 'ready' ? R : null;
      if (R && R.worker) { try { R.worker.w.terminate(); } catch (e) { /* gone */ } } // made for another channel or box
      const form = this.ui.anaForms.trace, params = Object.assign({}, (form && form.params) || {});
      const ref = this.traceRef = { img, data: img.data, roiKey: key, status: 'running', frac: 0, worker: new WorkerHost() };
      const args = part ? this.roiArgs(ANALYSIS_DEFS.trace, [img], params, part)
        : { op: 'trace', inputs: [{ data: img.data, kind: 'intensity', dtype: img.dtype }], dims: this.dims, spacing: this.spacing, params };
      const t0 = performance.now();
      ref.worker.call('op', args, [], (f) => { ref.frac = f; if (this.trace && this.trace.tip) this.requestRender('2d'); })
        .then((res) => {
          // only the trace is needed: its layers stay box-sized (pasted whole-image they took ~1 GB on a large stack).
          // Filled into this reference even when another nucleus is shown meanwhile: it is kept with its nucleus.
          if (part) this.roiResult(res, part, { layers: false });
          if (ref.data !== img.data) return;
          Object.assign(ref, this.traceMakeRef(res.trace, img));
          if (this.traceRef !== ref) return;
          this.log && this.log(`Reference trace for suggestions on "${img.name}" made in the background (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
          this.traceSuggestSoon();
        })
        .catch((e) => { ref.status = 'failed'; ref.error = e.message; if (this.traceRef === ref) this.ui.refreshTraceSelection(); })
        .finally(() => { try { ref.worker.w.terminate(); URL.revokeObjectURL(ref.worker.url); } catch (e) { /* gone */ } ref.worker = null; });
      return null;
    },
    /** Keep tracer result T (worker output, before any edits) as the suggestions' reference for image img. */
    traceSetRef(T, img) {
      if (!T || !img) return;
      if (this.traceRef && this.traceRef.worker && this.traceRef.data !== img.data) { try { this.traceRef.worker.w.terminate(); } catch (e) { /* gone */ } }
      this.traceRef = this.traceMakeRef(T, img);
    },
    /** A ready reference made from tracer result T on image img. */
    traceMakeRef(T, img) {
      return { img, data: img.data, roiKey: roiKeyOf(T.roi), status: 'ready', edges: T.edges.slice(), nodes: Object.assign({}, T.nodes), bridges: T.bridges.map((b) => Object.assign({}, b)),
        edgeChain: T.edgeChain ? T.edgeChain.slice() : null, gapCands: (T.gapCands || []).slice(), params: T.params, n: T.edges.length };
    },
    /** The suggestions for the trace being drawn, if they are still for its current end (else null). */
    traceSuggestions() {
      const t = this.trace, s = t && t.sugg;
      return s && t.tip && s.tip === t.tip && this.tool === 'trace' && t.clickMode === 'trace' && s.list.length ? s : null;
    },
    /** Suggest ways on from the trace's end shortly (after the view has redrawn); stale ones are dropped. */
    traceSuggestSoon() {
      const t = this.trace;
      clearTimeout(this._suggT);
      if (!t || !t.tip || !(this.traceSuggestLen > 0) || this.tool !== 'trace' || t.clickMode !== 'trace') return;
      const tip = t.tip;
      this._suggT = setTimeout(() => {
        if (this.trace !== t || t.tip !== tip) return;
        try { this.traceSuggestNow(); } catch (e) { console.warn('suggestions', e); }
        this.ui.refreshTraceSelection(); this.requestRender();
      }, 20);
    },
    /**
     * Continuations of the trace being drawn (t.sugg), from the reference trace: only where the trace's last
     * 1.5 µm runs along one of its chains, and only as far as the tracer was sure (see chainSuggestions).
     * Each is re-traced through the image; `end` (µm along it) is how much a key press takes.
     */
    traceSuggestNow() {
      const t = this.trace;
      t.sugg = null;
      const end = this.traceTipEnd(), at = this.traceTipAt();
      if (!end || (at && at.x)) return null; // suggestions follow the automatic trace of the SC: none along unpaired axes
      const R = this.traceEnsureRef();
      if (!R) return null;
      const L = this.traceSuggestLen || 5;
      const list = chainSuggestions(R, end.trail, { lmax: L, lfull: Math.max(15, L) }).map((g) => {
        const r = this.traceRefine(g.pts), full = polyLen(r.pts);
        return { pts: r.pts, full, end: Math.min(full, g.end * (full / Math.max(1e-9, g.full))), def: g.end };
      }).filter((g) => g.end >= 0.3);
      t.sugg = { tip: t.tip, node: end.node, list, focus: 0 };
      return t.sugg;
    },
    /**
     * A suggestion's route re-traced through the image, as clicks along it would be: waypoints every 0.8 µm
     * (on the brightest voxel next to the route), joined by the Trace tool's path search. The automatic trace
     * gives the route; its straight gap links and junction centres can lie beside the track.
     */
    traceRefine(pts) {
      const C = this.tracePathCache(), L = polyLen(pts);
      if (!C || L < 0.2) return { pts };
      const n = Math.max(1, Math.round(L / 0.8)), wps = [this.traceVox(pts[0])];
      for (let i = 1; i <= n; i++) wps.push(TracePath.snap(C, this.traceVox(TracePath.along(pts, (L * i) / n)), [1, 1, 1]));
      let out = [pts[0].slice()];
      for (let i = 1; i < wps.length; i++) {
        const G = TracePath.findPath(C, [wps[i - 1]], [wps[i]], { maxMargin: 0.4, zMargin: 0.5 });
        if (!G) return { pts };
        out = out.concat(G.pts.slice(1));
      }
      return { pts: out };
    },
    /** The state of the suggestions, for the status line. */
    traceSuggestInfo() {
      const at = this.traceTipAt();
      if (at && at.x) return 'No suggestions along unpaired axes (they follow the automatic trace of the SC channel).';
      if (!(this.traceSuggestLen > 0)) return 'Suggestions are off (Suggestions, above).';
      const img = this.traceImage(), R = this.traceRef;
      if (R && img && R.data === img.data && R.status === 'running') return `Suggestions: an automatic trace of "${img.name}" is being made in the background (${Math.round(100 * (R.frac || 0))}%); they appear when it is ready.`;
      if (R && img && R.data === img.data && R.status === 'failed') return `No suggestions: the background trace failed (${R.error || 'unknown error'}).`;
      const s = this.traceSuggestions();
      if (!s) return 'No suggestion here: suggestions appear only where your last 1.5 µm runs along the automatic trace, and stop where it was unsure.';
      const n = s.list.length, g = s.list[s.focus || 0];
      return `Suggested way on (dashed${n > 1 ? ', ' + n + ' of them' : ''}): press ${n > 1 ? '1–' + n : '1'} to take ${g.end.toFixed(1)} of ${g.full.toFixed(1)} µm. Shift+scroll takes more or less; or click on it where it should stop. Keep clicking to ignore it.`;
    },
    /** One line for the bottom of the XY view while tracing: what the keys do now. */
    traceHint() {
      const t = this.trace;
      if (!t || this.tool !== 'trace' || t.clickMode !== 'trace') return '';
      const tp = t.tip, name = (k) => (k > 0 ? 'chromosome ' + k : 'unassigned');
      if (!tp) return `New trace: ${name(t.active)} (click a row, or keys 1–9) · click along a chromosome`;
      const s = this.traceSuggestions(), img = this.traceImage(), R = this.traceRef, at = this.traceTipAt();
      if (at && at.x) {
        const ai = this.traceAxisImage();
        return `Tracing axis ${at.x} of ${name(at.k)} on ${ai ? ai.name : img ? img.name + ' (pick the axis channel under Axes on)' : '?'} · Tab: axis ${otherAx(at.x)} · F: pair up again · Shift+F: synapse here, new partner · click another trace's end: join it · Esc: done`;
      }
      let msg = `Tracing ${name(tp.k)}`;
      if (s) { const g = s.list[s.focus || 0]; msg += ` · ${s.list.length > 1 ? '1–' + s.list.length : '1'}: take ${g.end.toFixed(1)} µm · Shift+scroll: more / less · or click on it`; }
      else if (this.traceSuggestLen > 0 && R && img && R.data === img.data && R.status === 'running') msg += ` · suggestions: preparing (${Math.round(100 * (R.frac || 0))}%)`;
      if (at && at.k > 0) msg += ' · F: split into axes';
      return msg + ' · Esc: done';
    },
    /** Shift+scroll: move where the suggestion nearest the mouse stops (by `dir` steps of 0.25 µm). */
    traceSuggestScroll(dir, at) {
      const s = this.traceSuggestions();
      if (!s) return false;
      if (at && s.list.length > 1) { // the suggestion nearest the mouse
        let bd = Infinity;
        s.list.forEach((g, i) => { for (const p of g.pts) { const q = this.traceScreenOf(at.view, p), d = Math.hypot(q[0] - at.x, q[1] - at.y); if (d < bd) { bd = d; s.focus = i; } } });
      }
      const g = s.list[s.focus || 0];
      g.end = Math.max(0.3, Math.min(g.full, g.end + 0.25 * dir));
      this.ui.refreshTraceSelection();
      this.requestRender();
      return true;
    },
    /** A click on a suggestion (within 6 px) in a slice view: { i, s } (which, and µm along it), else null. */
    traceSuggestAt(at) {
      const s = this.traceSuggestions();
      if (!s || !at) return null;
      let best = null;
      s.list.forEach((g, i) => {
        let acc = 0;
        for (let j = 0; j < g.pts.length; j++) {
          if (j) acc += d3(g.pts[j], g.pts[j - 1]);
          const q = this.traceScreenOf(at.view, g.pts[j]), d = Math.hypot(q[0] - at.x, q[1] - at.y);
          if (d <= 6 && (!best || d < best.d)) best = { i, s: acc, d };
        }
      });
      return best;
    },
    /** Add suggestion k (1-based) to the trace, up to `upTo` µm along it (default: where it is set to stop). */
    traceSuggestAccept(k, upTo) {
      const t = this.trace, s = this.traceSuggestions();
      if (!s || k < 1 || k > s.list.length) return false;
      const g = s.list[k - 1], tip = t.tip, [W, H] = this.dims, I = this.traceImage();
      const pts = cutAt(g.pts, Math.max(0.1, upTo != null ? upTo : g.end));
      const vox = [];
      for (const p of pts) { const [x, y, z] = this.traceVox(p), v = (z * H + y) * W + x; if (vox[vox.length - 1] !== v) vox.push(v); }
      let isum = 0;
      if (I && I.data) for (const v of vox) isum += I.data[v];
      this.traceSnapshot();
      const nb = newNode(t, pts[pts.length - 1]);
      let chain = tip.chain != null ? tip.chain : null;
      const E = addEdge(t, s.node, nb, { pts, vox: Int32Array.from(vox), isum, icnt: vox.length }, tip.k, chain);
      if (chain == null && t.edgeChain) chain = t.edgeChain[E];
      t.tip = { kind: 'node', node: nb, k: tip.k, chain, own: [...(tip.kind === 'node' ? tip.own : []), E], fresh: tip.kind === 'node' ? tip.fresh : false, sid: tip.sid };
      t.sel = null;
      this.selectedLabel = Math.max(0, tip.k);
      if (this.traceReveal(tip.k)) this.displayVersion++;
      this.traceChanged();
      return true;
    },
    /** Segment ids of the trace segment i belongs to (see traceOf). */
    tracePiece(i) { return this.trace && this.trace.edges[i] ? [...traceOf(this.trace, i).edges] : []; },
    /** Stop drawing (or drop the selected trace / start point). */
    traceFinish() {
      const t = this.trace;
      if (!t || !t.tip) return;
      t.tip = null;
      this.ui.refreshTraceSelection();
      this.requestRender();
    },
    // ---------------------------------------------------------------- Erase tool
    /** The eraser's radius in screen px (Erase: the slider in the panel, or Shift+scroll), remembered between sessions. */
    traceEraseR() {
      if (!(this.eraseRadius > 0)) { let v = NaN; try { v = +localStorage.getItem('synaptoSnap.eraseRadius'); } catch (e) { /* storage off */ } this.eraseRadius = v >= 2 && v <= 80 ? v : 10; }
      return this.eraseRadius;
    },
    traceSetEraseR(px) {
      this.eraseRadius = Math.max(2, Math.min(80, Math.round(px)));
      try { localStorage.setItem('synaptoSnap.eraseRadius', String(this.eraseRadius)); } catch (e) { /* storage off */ }
      if (this.ui.eraseSlider) this.ui.eraseSlider.set(this.eraseRadius, true);
      this.ui.refreshTraceSelection();
      this.requestRender('2d');
    },
    traceEraseStart(view, u, v) {
      this.traceStroke = { view, pts: [[u, v]], R: this.traceEraseR() / Math.max(1e-9, view.zoom), erase: true };
    },
    /** Erase what the brush stroke went over: segments are cut where the brush starts and ends along them. */
    traceEraseEnd() {
      const st = this.traceStroke, t = this.trace;
      this.traceStroke = null;
      if (!st || !t) return;
      const view = st.view, proj = traceProjector(view), Rpx = st.R * view.zoom;
      const S = st.pts.map(([u, v]) => view.toScreen(u, v));
      const dS = (s) => {
        let best = Infinity;
        for (let i = 0; i < S.length; i++) {
          const a = S[Math.max(0, i - 1)], b = S[i], vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
          let tt = l2 ? ((s[0] - a[0]) * vx + (s[1] - a[1]) * vy) / l2 : 0;
          tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
          best = Math.min(best, Math.hypot(a[0] + tt * vx - s[0], a[1] + tt * vy - s[1]));
        }
        return best;
      };
      const inside = (p) => { const s = proj(p); return !!s && dS(s) <= Rpx; };
      const atNode = chromsAtNodes(t), dropB = new Set();
      t.bridges.forEach((b, i) => {
        if (b.on === false || !bridgeShown(t, ...bridgeChroms(t, b, atNode))) return;
        for (let f = 0; f <= 1.0001; f += 0.1) if (inside([0, 1, 2].map((a) => b.pa[a] + (b.pb[a] - b.pa[a]) * f))) { dropB.add(i); break; }
      });
      const touched = [];
      t.edges.forEach((e, i) => { if (!edgeShown(t, i)) return; const fl = e.pts.map(inside); if (fl.some(Boolean)) touched.push([i, fl]); });
      if (!touched.length && !dropB.size) { this.toast('Nothing to erase there (hidden traces, and on a slice those away from it, are left alone)'); this.requestRender('2d'); return; }
      this.traceSnapshot();
      const dropE = new Set();
      let len = 0;
      for (const [i, fl] of touched) {
        // cut at the last point before the brush and the first point after it, so kept parts keep all their points
        const cuts = new Set();
        for (let j = 0; j + 1 < fl.length; j++) { if (!fl[j] && fl[j + 1]) cuts.add(j); else if (fl[j] && !fl[j + 1]) cuts.add(j + 1); }
        const order = [...cuts].filter((j) => j > 0 && j < fl.length - 1).sort((a, b) => b - a);
        const pieces = [];
        let end = fl.length - 1;
        for (const j of order) { const r = splitEdge(this, t, i, j); if (r.e2 >= 0) pieces.push([r.e2, j, end]); end = j; }
        pieces.push([i, 0, end]);
        for (const [id, a, b] of pieces) {
          let gone = false;
          for (let j = a; j <= b && !gone; j++) if (fl[j]) gone = true;
          if (!gone && pieces.length > 1 && t.edges[id].length < 0.06) gone = true; // no slivers
          if (gone) { dropE.add(id); len += t.edges[id].length; }
        }
      }
      deleteItems(t, dropE, dropB);
      this.toast(`Erased ${fmtNum(len)} µm of trace${dropB.size ? ` and ${dropB.size} link${dropB.size > 1 ? 's' : ''}` : ''} — Ctrl+Z restores`);
      this.traceChanged();
      this.requestRender();
    },
    /** Erase click: the whole trace clicked (a link: just that link). */
    traceEraseClick(hit) {
      const t = this.trace;
      if (!hit) { this.toast('Click a trace to erase all of it, or drag over part of one'); return; }
      if (hit.type === 'bridge') { this.traceDelete(new Set(), new Set([hit.id])); return; }
      const T = traceOf(t, hit.id);
      let len = 0;
      for (const i of T.edges) len += t.edges[i].length;
      this.traceSnapshot();
      deleteItems(t, T.edges, T.bridges);
      this.toast(`Erased the whole trace (${T.k ? 'chromosome ' + T.k + ' piece' : 'unassigned'}, ${fmtNum(len)} µm) — Ctrl+Z restores`);
      this.traceChanged();
      this.requestRender();
    },
    traceGuideStart(view, u, v) {
      const t = this.trace, w = (t.params && t.params.width) || 0.15;
      this.traceStroke = { view, pts: [[u, v]], R: Math.max(0.18, 1.2 * w, 7 / Math.max(1e-9, view.zoom)) };
    },
    traceGuideEnd() {
      const st = this.traceStroke;
      this.traceStroke = null;
      if (!st) return;
      const [sx, sy] = this.spacing;
      const um = st.pts.map(([u, v]) => [(u - 0.5) * sx, (v - 0.5) * sy]);
      const zHint = isProjected(this, 'xy') ? null : st.view.index;
      this.traceGuide(um, st.R, zHint);
    },
    /**
     * Guide stroke: the user paints the true course of the active chromosome. Re-trace it from the image
     * inside the band, hook both ends onto the active chromosome's pieces (or unassigned ones), and take
     * the active chromosome off segments that lie in the band (they are the wrong route through it).
     */
    traceGuide(stroke, R, zHint) {
      const t = this.trace, k = t.active;
      const len = stroke.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - stroke[i - 1][0], p[1] - stroke[i - 1][1]) : 0), 0);
      if (len < 2 * R) { this.toast('Drag further along the chromosome (the stroke was very short)'); this.requestRender('2d'); return; }
      // you see what a stroke changes: it shows the traces and the chromosome drawn (the unassigned pieces when unassigning)
      if (this.traceReveal(k)) this.traceVisChanged();
      const dStroke = (p) => {
        let best = Infinity;
        for (let i = 1; i < stroke.length; i++) {
          const a = stroke[i - 1], b = stroke[i], vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
          let tt = l2 ? ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2 : 0;
          tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
          best = Math.min(best, Math.hypot(a[0] + tt * vx - p[0], a[1] + tt * vy - p[1]));
        }
        return best;
      };
      const fracIn = (e) => e.pts.reduce((s, p) => s + (dStroke(p) <= R ? 1 : 0), 0) / e.pts.length;
      // hidden chromosomes are left alone by strokes
      if (k === DEL) { // delete band: remove every visible segment lying mostly inside it, assigned or not
        const drop = new Set();
        t.edges.forEach((e, i) => { if (edgeShown(t, i) && fracIn(e) >= 0.5) drop.add(i); });
        if (!drop.size) { this.toast('No segments lie along that stroke'); this.requestRender('2d'); return; }
        this.traceDelete(drop);
        return;
      }
      if (k === 0) { // eraser band: unassign every segment lying mostly inside it
        this.traceSnapshot();
        let n = 0;
        t.edges.forEach((e, i) => { if ((t.edgeChrom[i] || t.edgeChrom2[i]) && edgeShown(t, i) && fracIn(e) >= 0.5) { t.edgeChrom[i] = 0; t.edgeChrom2[i] = 0; n++; } });
        if (!n) { t.undo.pop(); this.toast('No assigned segments lie along that stroke'); this.requestRender('2d'); return; }
        this.toast(`Unassigned ${n} segment${n > 1 ? 's' : ''}`);
        this.traceChanged();
        return;
      }
      const img = this.traceImage();
      if (!img) return this.toast('Guide needs the intensity image the trace was made from — open or keep that channel loaded', 'warn');
      // hook-up points: nearest point of the active chromosome's segments to each stroke end, else of unassigned ones
      const sz = this.spacing[2];
      // drawn on a single slice: stay within the depth where traces show and can be clicked around it
      const zWin = zHint != null ? Math.max(0.3, 3 * traceDepth(this)) : 0;
      let zFree = false; // set when nothing could be followed near the slice and depth was left open
      const snap = (c) => {
        for (const want of [(i) => t.edgeChrom[i] === k || t.edgeChrom2[i] === k, (i) => !t.edgeChrom[i] && !t.edgeChrom2[i]]) {
          let best = null;
          t.edges.forEach((e, i) => {
            if (!want(i) || !edgeShown(t, i)) return;
            e.pts.forEach((p, j) => {
              if (zWin && !zFree && Math.abs(p[2] - zHint * sz) > zWin) return;
              const d = Math.hypot(p[0] - c[0], p[1] - c[1]) + (zHint != null ? 0.3 * Math.abs(p[2] - zHint * sz) : 0);
              if (d <= R && (!best || d < best.d)) best = { d, id: i, j, p };
            });
          });
          if (best) return best;
        }
        return null;
      };
      const findEnds = () => {
        const en = [snap(stroke[0]), snap(stroke[stroke.length - 1])];
        if (en[0] && en[1] && en[0].id === en[1].id && Math.abs(en[0].j - en[1].j) < 2) en[1] = null;
        return en;
      };
      let ends = findEnds();
      const sg = (t.deconv && t.deconv.sigma) || 0;
      // if keeping to the stroke's order finds no path (rare), try once without it; if nothing can be
      // followed near the slice, follow the image in depth rather than refuse (and say so)
      const run = (w) => guidePath(this, img, stroke, R, ends, zHint, sg, true, w) || guidePath(this, img, stroke, R, ends, zHint, sg, false, w);
      let G = run(zWin);
      if (!G && zWin) { zFree = true; ends = findEnds(); G = run(0); }
      if (!G || G.pts.length < 2) return this.toast('Could not follow the image along that stroke — paint over the track itself', 'warn');
      this.traceSnapshot();
      // cut the hooked-up segments at the hook points (the later point first when both are on one segment)
      const order = [0, 1].filter((s) => ends[s]).sort((p, q) => (ends[p].id === ends[q].id ? ends[q].j - ends[p].j : 0));
      const nodeAt = [null, null];
      for (const s of order) nodeAt[s] = splitEdge(this, t, ends[s].id, ends[s].j).node;
      const na = nodeAt[0] != null ? nodeAt[0] : newNode(t, G.pts[0]);
      const nb = nodeAt[1] != null ? nodeAt[1] : newNode(t, G.pts[G.pts.length - 1]);
      G.pts[0] = t.nodes[na].slice(); G.pts[G.pts.length - 1] = t.nodes[nb].slice();
      // the active chromosome leaves segments lying in the band (it now runs along the new trace)
      let replaced = 0;
      t.edges.forEach((e, i) => {
        if ((t.edgeChrom[i] === k || t.edgeChrom2[i] === k) && fracIn(e) >= 0.5) {
          if (t.edgeChrom[i] === k) { t.edgeChrom[i] = t.edgeChrom2[i]; t.edgeChrom2[i] = 0; } else t.edgeChrom2[i] = 0;
          replaced++;
        }
      });
      const E = t.edges.length;
      t.edges.push({ a: na, b: nb, pts: G.pts, length: polyLen(G.pts), vox: G.vox, isum: G.isum, icnt: G.icnt, guided: true });
      t.edgeChrom = grow(t.edgeChrom, E + 1); t.edgeChrom[E] = k;
      t.edgeChrom2 = grow(t.edgeChrom2, E + 1);
      if (t.edgeChain) { t.edgeChain = grow(t.edgeChain, E + 1); t.edgeChain[E] = t.edgeChain.reduce((m, v) => Math.max(m, v), 0) + 1; }
      t.sel = { type: 'edge', id: E };
      this.selectedLabel = k;
      this.toast((zFree ? `No track could be followed within ±${fmtNum(zWin)} µm of this slice, so the depth was taken from the image (it may run in another layer). ` : '') +
        `Re-traced ${fmtNum(t.edges[E].length)} µm for chromosome ${k}` + (replaced ? `, replacing ${replaced} segment${replaced > 1 ? 's' : ''} in the band` : '') +
        ((!ends[0] || !ends[1]) && t.mode !== 'manual' ? ` — ${!ends[0] && !ends[1] ? 'neither end was' : 'one end was not'} on a piece of chromosome ${k} or an unassigned piece, so ${!ends[0] && !ends[1] ? 'it is' : 'that end is'} left free (use Link to join it)` : ''));
      this.traceChanged();
    },
    /** The intensity layer to re-trace from: the trace's own input if still loaded, else the first visible intensity layer. */
    traceImage() {
      const t = this.trace, N = this.dims ? this.dims[0] * this.dims[1] * this.dims[2] : 0;
      const ok = (L) => L && L.kind === 'intensity' && this.layers.includes(L) && L.data && L.data.length === N;
      if (ok(t.traceOn)) return t.traceOn; // picked under "Trace on" in the Edit panel
      if (ok(t.imageLayer)) return t.imageLayer;
      return this.traceSCChannel() || this.layers.find((L) => ok(L) && L.disp.visible) || this.layers.find(ok) || null;
    },
    /**
     * The channel to trace chromosomes on: the most line-like of the file's channels (the SC / ZYP1 channel),
     * measured once per channel. Processed layers are only considered when there are no original channels.
     */
    traceSCChannel() {
      if (!this.dims) return null;
      const N = this.dims[0] * this.dims[1] * this.dims[2];
      const all = this.layers.filter((L) => L.kind === 'intensity' && L.data && L.data.length === N);
      const orig = all.filter((L) => L.source && L.source.c != null), pool = orig.length ? orig : all;
      if (pool.length <= 1) return pool[0] || null;
      this._lineScore = this._lineScore || new WeakMap();
      let best = null, bs = -1;
      for (const L of pool) {
        let s = this._lineScore.get(L.data);
        if (s == null) { s = lineScore(projectedXY(this, L), this.dims, this.spacing); this._lineScore.set(L.data, s); }
        if (s > bs) { bs = s; best = L; }
      }
      return best;
    },
    traceSelect(hit) {
      if (!this.trace) return;
      this.trace.sel = hit;
      if (hit && hit.type === 'edge') this.selectedLabel = this.trace.edgeChrom[hit.id] || 0;
      this.ui.refreshTraceSelection();
      this.requestRender();
    },
    /**
     * Show segment i ([ / ] along the chromosome whose row was clicked, or a click on the unassigned row; k = that
     * chromosome, 0 = unassigned): highlights it alone (a row highlight lets go, so Delete takes only this segment),
     * shows it if it was hidden and brings it into view on the slice views. It does not change the mode: outside Edit
     * mode this is only for looking; in Edit mode Delete deletes it, and in Select mode 1–9 and 0 reassign it.
     */
    traceSelectSegment(i, k) {
      const t = this.trace;
      if (!t || !t.edges[i]) return;
      if (k != null) this.ui.segChrom = k;
      if (!edgeShown(t, i)) this.traceReveal(t.edgeChrom[i] || t.edgeChrom2[i] || 0);
      t.visible = true;
      t.anchor = null; t.linkFrom = null; t.hl = null;
      t.sel = { type: 'edge', id: i };
      this.selectedLabel = t.edgeChrom[i] || 0;
      this.traceFocus(t.edges[i].pts);
      this.displayVersion++;
      this.ui.refreshTrace();
      this.requestRender();
    },
    /**
     * Highlight chromosomes or an axis (axis: its name, from the axis rows under an opened chromosome) from their rows, in white in every view.
     * how: null, a plain click (that row alone; the same row again lets go); 'add', Ctrl+click (adds the row, or takes
     * it out); 'range', Shift+click (the rows from the last one clicked to this one, in the table's order).
     * Chromosomes: t.hl = { k, ks } (k the last clicked, ks all of them). With Edit on, Delete then deletes them
     * (traceDeleteHl). The click mode stays as it is.
     */
    traceHighlight(k, axis = null, how = null) {
      const t = this.trace;
      if (!t) return;
      const cur = t.hl && !t.hl.axis ? t.hl.ks || new Set([t.hl.k]) : null;
      if (axis) {
        const same = t.hl && t.hl.axis === axis;
        const x = same ? null : homologs(t).find((y) => y.name === axis);
        t.hl = x ? { axis, k: x.k, edges: x.edges, unEdges: x.unEdges } : null;
        // its chromosome's row (or its multivalent's) opens once, now; ▸ can still fold it while the axis stays highlighted
        if (x) { const g = multivalents(t).get(x.k); (this.ui.traceOpen || (this.ui.traceOpen = new Set())).add(g ? g[0] : x.k); }
      } else if (how === 'add' && cur) {
        const ks = new Set(cur);
        if (ks.has(k)) ks.delete(k); else ks.add(k);
        t.hl = ks.size ? { k: ks.has(k) ? k : [...ks].pop(), ks } : null;
        if (ks.has(k)) t.hlAnchor = k;
      } else if (how === 'range' && cur && t.hlAnchor != null) {
        const order = this.ui.traceRowOrder || [], a = order.indexOf(t.hlAnchor), b = order.indexOf(k);
        const ks = a < 0 || b < 0 ? new Set([k]) : new Set(order.slice(Math.min(a, b), Math.max(a, b) + 1));
        t.hl = { k, ks };
      } else {
        const same = cur && cur.size === 1 && cur.has(k);
        t.hl = same ? null : { k, ks: new Set([k]) };
        t.hlAnchor = k;
      }
      if (t.hl) {
        t.sel = null; t.active = t.hl.k; this.ui.segChrom = t.hl.k;
        this.selectedLabel = t.hl.ks && t.hl.ks.size > 1 ? 0 : t.hl.k; // the labels layer lights one chromosome; lines show them all
      }
      this.ui.refreshTrace(); this.requestRender();
    },
    /**
     * A multivalent's row clicked (2026-12-17): highlight all its chromosomes g (again: let go; how 'add': add them to,
     * or take them out of, the highlighted rows). The active chromosome stays the one it was if that is one of them,
     * else becomes its lowest.
     */
    traceHighlightGroup(g, how = null) {
      const t = this.trace;
      if (!t) return;
      const cur = t.hl && !t.hl.axis ? t.hl.ks || new Set([t.hl.k]) : null;
      let ks;
      if (how === 'add' && cur) { ks = new Set(cur); const all = g.every((k) => ks.has(k)); for (const k of g) if (all) ks.delete(k); else ks.add(k); }
      else ks = cur && cur.size === g.length && g.every((k) => cur.has(k)) ? new Set() : new Set(g);
      const keep = g.includes(t.active) ? t.active : g[0];
      t.hl = ks.size ? { k: ks.has(keep) ? keep : [...ks][0], ks } : null;
      t.hlAnchor = g[0];
      if (t.hl) { t.sel = null; t.active = t.hl.k; this.ui.segChrom = t.hl.k; this.selectedLabel = ks.size > 1 ? 0 : t.hl.k; }
      this.ui.refreshTrace(); this.requestRender();
    },
    /**
     * Delete the highlighted chromosomes or axis: a chromosome's segments (one it shares with a chromosome not being
     * deleted only loses this one's number); an axis's unpaired segments (its synapsed part belongs to both
     * homologues). Chromosomes above deleted ones move down to close the gap, keeping their colours (traceCompact). The click
     * mode stays as it is (Trace stays Trace). Returns true when something was highlighted.
     */
    traceDeleteHl() {
      const t = this.trace, hl = t && t.hl;
      if (!hl) return false;
      const ks = hl.axis ? null : hl.ks || new Set([hl.k]);
      const drop = new Set(), unshare = [];
      t.edges.forEach((e, i) => {
        if (hl.axis) { if (hl.unEdges.has(e)) drop.add(i); return; }
        const c1 = t.edgeChrom[i], c2 = t.edgeChrom2[i];
        if (!inChroms(ks, c1, c2)) return;
        if (!c1 && !c2) { drop.add(i); return; } // an unassigned piece (the none row)
        const other = c1 > 0 && ks.has(c1) ? c2 : c1;
        if (other > 0 && !ks.has(other)) unshare.push(i); else drop.add(i);
      });
      const name = hl.axis ? 'axis ' + hl.axis : chromList([...ks]);
      t.hl = null;
      if (hl.axis && !drop.size) {
        this.toast(`Axis ${hl.axis} has no unpaired stretch to delete (its synapsed part belongs to both axes)`);
        this.ui.refreshTrace(); this.requestRender(); return true;
      }
      // chromosomes: deleted ones go, and those above them move down a number, keeping their colours (traceCompact)
      const prior = this.traceNumbering();
      this.traceSnapshot();
      t.undo[t.undo.length - 1].renum = prior; // Ctrl+Z gives back the numbers' colours, hidden set and active one
      for (const i of unshare) { if (ks.has(t.edgeChrom[i])) t.edgeChrom[i] = t.edgeChrom2[i]; t.edgeChrom2[i] = 0; }
      let len = 0;
      for (const i of drop) len += t.edges[i].length;
      if (drop.size) deleteItems(t, drop, new Set());
      t.sel = null; t.tip = null; t.anchor = null; t.linkFrom = null;
      const moved = ks ? this.traceCompact(ks) : '';
      this.toast((drop.size || unshare.length ? `Deleted ${name}: ${drop.size} segment${drop.size === 1 ? '' : 's'} (${fmtNum(len)} µm)` : `Removed ${name} (no segments)`) +
        (unshare.length ? `; ${unshare.length} shared with another chromosome kept for it` : '') + (moved ? `; ${moved}` : '') + ' — Ctrl+Z restores');
      this.traceChanged();
      this.requestRender();
      return true;
    },
    /** Drop the highlighted segment (and the chromosome highlight it lit). */
    traceUnselect() {
      const t = this.trace;
      if (!t) return;
      t.sel = null; t.hl = null;
      if (this.selectedLabel) { this.selectedLabel = 0; if (this.ui.labelSelected) this.ui.labelSelected(0); }
      this.ui.refreshTrace();
      this.requestRender();
    },
    /**
     * Next (+1) or previous (−1) segment along the chromosome whose row was last clicked (or the shown segment's).
     * With none shown yet, ] starts at its first segment and [ at its last.
     */
    traceStepSegment(dir) {
      const t = this.trace;
      if (!t) return;
      const list = this.ui.segListOrder ? this.ui.segListOrder() : [];
      if (!t.sel || t.sel.type !== 'edge') {
        if (this.ui.segChrom == null) return this.toast('Click a chromosome\'s row in the trace table first; then [ and ] step through its segments');
        if (!list.length) return this.toast('That chromosome has no segments');
        return this.traceSelectSegment(dir > 0 ? list[0] : list[list.length - 1]);
      }
      if (!list.length) return this.toast('No segments in the list');
      const ui = this.ui, cur = list.indexOf(t.sel.id);
      if (cur < 0 && ui.segLastChrom === ui.segChrom && ui.segLastList) {
        // the selected segment just left this list (reassigned): carry on from its place in the list as it was
        const old = ui.segLastList, p = old.indexOf(t.sel.id);
        if (p >= 0) {
          for (let q = p + dir; q >= 0 && q < old.length; q += dir) if (list.includes(old[q])) return this.traceSelectSegment(old[q]);
          return this.toast(dir > 0 ? 'That was the last segment' : 'That was the first segment');
        }
      }
      const j = cur >= 0 ? cur + dir : dir > 0 ? 0 : list.length - 1;
      if (j < 0 || j >= list.length) return this.toast(j < 0 ? 'That is the first segment' : 'That is the last segment');
      this.traceSelectSegment(list[j]);
    },
    /** Move the slice cursor to the middle of a polyline (µm) and pan slice views that do not show all of it. */
    traceFocus(pts) {
      if (!pts || !pts.length || !this.dims) return;
      const [sx, sy, sz] = this.spacing, [W, H, D] = this.dims, m = pts[pts.length >> 1];
      const c = this.cursor;
      c[0] = clampInt(m[0] / sx, 0, W - 1); c[1] = clampInt(m[1] / sy, 0, H - 1); c[2] = clampInt(m[2] / sz, 0, D - 1);
      const shown = Object.values(this.sliceViews || {}).filter((v) => v.host.clientWidth && v.host.clientHeight && v.zoom);
      const uvOf = (v, p) => (v.axis === 'xy' ? [p[0], p[1]] : v.axis === 'xz' ? [p[0], p[2]] : [p[2], p[1]]);
      const offIn = (v) => {
        const [px, py] = v.pxSize(), w = v.host.clientWidth, hh = v.host.clientHeight;
        return pts.some((p) => { const [a, b] = uvOf(v, p), X = (a + px / 2 - v.cx) * v.zoom + w / 2, Y = (b + py / 2 - v.cy) * v.zoom + hh / 2; return X < 24 || Y < 24 || X > w - 24 || Y > hh - 24; });
      };
      // Ortho panes move together (App.syncOrtho): if one has to move, all are centred on the segment
      const move = this.view === 'ortho' ? (shown.some(offIn) ? shown : []) : shown.filter(offIn);
      for (const v of move) { const [px, py] = v.pxSize(), [a, b] = uvOf(v, m); v.cx = a + px / 2; v.cy = b + py / 2; v.fitted = false; }
      this.cursorChanged();
    },
    /** Click on a traced segment in any view, interpreted by the current click mode. */
    traceClick(hit, ev = {}, at = null) {
      const t = this.trace;
      if (!t) return;
      // The chromosome last clicked on becomes the active one (the ✎ row; new traces go to it), until a row of the table
      // is clicked (2026-12-17, requested). In Trace mode: the trace being drawn or extended after the click (or, when
      // the click finished it, the one it was), else the trace clicked; in Select mode the segment's chromosome. Not in
      // Paint (it gives pieces the active number) or Erase.
      const k0 = t.tip ? t.tip.k : null, edgeK = () => (hit && hit.type === 'edge' && hit.id < t.edges.length ? kOf(t, hit.id) : 0);
      const follow = (k) => { if (k > 0 && k !== t.active && this.trace === t) { t.active = k; this.ui.refreshTrace(); } };
      if (t.clickMode === 'trace') { this.traceTraceClick(hit, ev, at); follow(t.tip ? t.tip.k : k0 != null ? k0 : edgeK()); return; }
      if (t.clickMode === 'erase') { this.traceEraseClick(hit); return; }
      if (!hit) { this.traceSelect(null); return; }
      if (t.clickMode === 'select' || t.clickMode === 'guide' || (hit.type === 'bridge' && t.active !== DEL)) { this.traceSelect(hit); if (t.clickMode !== 'paint' && t.clickMode !== 'route') follow(edgeK()); return; }
      const k = t.active, shared = !!(ev.shiftKey || t.shared) && k > 0;
      if (k === DEL) { this.traceDeleteClick(hit, ev); return; }
      let edges;
      if (t.clickMode === 'paint') {
        edges = ev.altKey || !t.edgeChain ? [hit.id] : t.edges.map((_, i) => i).filter((i) => t.edgeChain[i] === t.edgeChain[hit.id] && (i === hit.id || edgeShown(t, i)));
        this.traceSnapshot();
      } else {
        this.traceSnapshot();
        if (t.anchor != null && t.anchor !== hit.id) {
          const r = this.tracer.route(t, t.anchor, hit.id);
          // a route that is a long detour for two nearby clicks is not what was meant
          const mid = (i) => t.edges[i].pts[t.edges[i].pts.length >> 1];
          const pa = mid(t.anchor), pb = mid(hit.id);
          const straight = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
          const along = r ? r.edges.slice(1, -1).reduce((s, i) => s + t.edges[i].length, 0) : Infinity;
          if (!r || along > 2.5 * straight + 1.5) {
            // trust the user: join the two clicked pieces directly at their nearest ends
            const A = t.edges[t.anchor], B = t.edges[hit.id];
            let best = null;
            for (const a of [A.a, A.b]) for (const b of [B.a, B.b]) { const d = d3(t.nodes[a], t.nodes[b]); if (a !== b && (!best || d < best.d)) best = { a, b, d }; }
            if (best) addUserLink(t, best.a, best.b);
            edges = [hit.id];
            this.toast(`No path along the trace${r ? ' without a long detour' : ''} — linked the two pieces directly at their nearest ends (${fmtNum(best ? best.d : 0)} µm). Ctrl+Z if that is wrong; use Link to choose the ends yourself.`);
          } else {
            edges = r.edges;
            for (const gi of r.gaps) {
              const g = t.gapCands[gi], ea = g.x >> 1, eb = g.y >> 1;
              if (g.user) { addUserLink(t, g.a, g.b); continue; }
              const have = t.bridges.find((b) => (b.ea === ea && b.eb === eb) || (b.ea === eb && b.eb === ea));
              if (have) have.on = true;
              else t.bridges.push({ a: g.a, b: g.b, pa: g.pa, pb: g.pb, length: g.d, ea, eb, on: true, manual: true });
            }
          }
        } else edges = [hit.id];
        t.anchor = hit.id;
      }
      for (const i of edges) {
        if (k === 0) { t.edgeChrom[i] = 0; t.edgeChrom2[i] = 0; }
        else if (shared) { if (t.edgeChrom[i] !== k) t.edgeChrom2[i] = k; }
        else { t.edgeChrom[i] = k; if (t.edgeChrom2[i] === k) t.edgeChrom2[i] = 0; }
      }
      t.sel = hit;
      this.selectedLabel = k;
      this.traceReveal(k);
      this.traceChanged();
    },
    /** Delete tool click: Paint deletes the whole piece (Alt: one segment); Route deletes the stretch between two clicks. */
    traceDeleteClick(hit, ev = {}) {
      const t = this.trace;
      if (hit.type === 'bridge') { this.traceDelete(new Set(), new Set([hit.id])); return; }
      if (t.clickMode === 'route') {
        if (t.anchor == null || t.anchor === hit.id) { t.anchor = hit.id; this.ui.refreshTraceSelection(); this.requestRender(); return; }
        const r = this.tracer.route(t, t.anchor, hit.id), a0 = t.anchor;
        t.anchor = null;
        this.traceDelete(new Set(r ? r.edges.filter((i) => i === a0 || i === hit.id || edgeShown(t, i)) : [hit.id]));
        if (!r) this.toast('No path along the trace between those clicks — deleted only the segment clicked last. Ctrl+Z restores it.');
        return;
      }
      const edges = ev.altKey || !t.edgeChain ? [hit.id] : t.edges.map((_, i) => i).filter((i) => t.edgeChain[i] === t.edgeChain[hit.id] && (i === hit.id || edgeShown(t, i)));
      this.traceDelete(new Set(edges));
    },
    /** Delete segments and/or links from the trace altogether (undoable). */
    traceDelete(dropE, dropB = new Set()) {
      const t = this.trace;
      if (!t || (!dropE.size && !dropB.size)) return;
      this.traceSnapshot();
      let len = 0;
      for (const i of dropE) len += t.edges[i].length;
      deleteItems(t, dropE, dropB);
      const parts = [];
      if (dropE.size) parts.push(`${dropE.size} segment${dropE.size > 1 ? 's' : ''} (${fmtNum(len)} µm)`);
      if (dropB.size) parts.push(`${dropB.size} link${dropB.size > 1 ? 's' : ''}`);
      this.toast(`Deleted ${parts.join(' and ')} — Ctrl+Z restores`);
      this.traceChanged();
      this.requestRender();
    },
    /**
     * The Delete key in Edit mode with something highlighted that was not picked from the rows (those: traceDeleteHl):
     * the segment or link picked (shown with [ / ], or in Select mode), whatever the click mode; or, in Trace mode,
     * the trace picked to extend (white). A chromosome this leaves with no segments goes, as when its row is deleted:
     * those above it move down a number (traceCompact). Ctrl+Z brings it all back. Returns false when nothing is highlighted.
     */
    traceDeleteLit() {
      const t = this.trace;
      if (!t) return false;
      const tip = t.clickMode === 'trace' && t.tip && t.tip.kind === 'trace' && t.tip.edges.length ? t.tip : null;
      if (!t.sel && !tip) return false;
      const dropE = t.sel ? (t.sel.type === 'edge' ? new Set([t.sel.id]) : new Set()) : new Set(tip.edges);
      const dropB = t.sel && t.sel.type !== 'edge' ? new Set([t.sel.id]) : new Set();
      // chromosomes this empties: they go, and those above them move down a number (traceCompact)
      const hit = new Set(), left = new Set();
      t.edges.forEach((_, i) => { for (const c of [t.edgeChrom[i], t.edgeChrom2[i]]) if (c > 0) (dropE.has(i) ? hit : left).add(c); });
      const emptied = new Set([...hit].filter((c) => !left.has(c)));
      const prior = this.traceNumbering();
      this.traceSnapshot();
      t.undo[t.undo.length - 1].renum = prior; // Ctrl+Z gives back the numbers' colours, hidden set and active one
      let len = 0;
      for (const i of dropE) len += t.edges[i].length;
      deleteItems(t, dropE, dropB);
      t.tip = null;
      const moved = this.traceCompact(emptied);
      const parts = [];
      if (dropE.size) parts.push(`${dropE.size} segment${dropE.size > 1 ? 's' : ''} (${fmtNum(len)} µm)`);
      if (dropB.size) parts.push(`${dropB.size} link${dropB.size > 1 ? 's' : ''}`);
      this.toast(`Deleted ${parts.join(' and ')}` + (emptied.size ? ` — that was all of ${chromList([...emptied])}` : '') + (moved ? `; ${moved}` : '') + ' — Ctrl+Z restores');
      this.traceChanged();
      this.requestRender();
      return true;
    },
    /** The lowest chromosome number with no segments: what + New chromosome adds. */
    traceFreeNumber() {
      const t = this.trace, used = new Set();
      for (let i = 0; i < t.edges.length; i++) { if (t.edgeChrom[i] > 0) used.add(t.edgeChrom[i]); if (t.edgeChrom2[i] > 0) used.add(t.edgeChrom2[i]); }
      let k = 1;
      while (used.has(k)) k++;
      return k;
    },
    /** Is a new trace being drawn (one that has not joined another yet), so a row click or + numbers it? */
    traceDrawingNew() {
      const t = this.trace, tp = t && this.tool === 'trace' && t.clickMode === 'trace' ? t.tip : null;
      return !!(tp && (tp.kind === 'point' || (tp.kind === 'node' && tp.fresh)));
    },
    /**
     * + New chromosome (the last row of the table): the lowest free number becomes the active chromosome, so new
     * traces (and Paint) go to it, and its row shows, empty, until it is traced or deleted (t.added). A new trace being drawn takes the
     * number at once. It does not change the mode or switch editing on.
     */
    traceNewChromosome() {
      const t = this.trace;
      if (!t) return;
      const k = this.traceFreeNumber(), already = t.active === k || !!(t.added && t.added.has(k));
      if (this.traceDrawingNew()) this.traceDigit(k, false, true); // the trace in progress becomes chromosome k
      t.active = k; t.anchor = null; t.linkFrom = null;
      (t.added || (t.added = new Set())).add(k); // its row shows, empty, until it is traced or deleted
      this.selectedLabel = 0; this.ui.segChrom = k;
      const goes = this.tool === 'trace' ? (t.clickMode === 'paint' ? 'Paint gives segments to it' : 'new traces go to it') : 'with ✎ Edit traces on, new traces go to it';
      this.toast(already ? `Chromosome ${k} is already in the table, not traced yet: ${goes}` : `Chromosome ${k} added: ${goes}`);
      this.ui.refreshTrace(); this.requestRender();
    },
    /** What chromosome numbers carry besides the segments (undone with a renumbering). */
    traceNumbering() {
      const t = this.trace;
      return { colors: Object.assign({}, t.colors || {}), hidden: new Set(t.hidden || []), gone: new Set(t.gone || []), added: new Set(t.added || []), active: t.active, selectedLabel: this.selectedLabel };
    },
    /**
     * Chromosomes D were just deleted (they have no segments left): every chromosome above them moves down to close
     * the gap (3 deleted: 4 → 3, 5 → 4…), keeping its colour (stored in t.colors where it now differs from its new
     * number's palette colour). Its hidden state, the active chromosome, the open rows and the [ / ] list follow it.
     * The numbers left free at the top leave the table (t.gone), as deleted rows did. Returns a note on what moved
     * ("chromosomes 4–8 are now 3–7, in the same colours"), or ''.
     */
    traceCompact(D) {
      const t = this.trace, ui = this.ui;
      const del = [...D].filter((k) => k > 0).sort((a, b) => a - b);
      if (!del.length) return '';
      const Dset = new Set(del), f = (k) => (k > 0 ? k - del.filter((d) => d < k).length : k);
      let K = t.n || 0;
      for (let i = 0; i < t.edges.length; i++) K = Math.max(K, t.edgeChrom[i], t.edgeChrom2[i]);
      for (const k of Object.keys(t.colors || {})) K = Math.max(K, +k);
      const has = new Set();
      for (let i = 0; i < t.edges.length; i++) { if (t.edgeChrom[i] > 0) has.add(t.edgeChrom[i]); if (t.edgeChrom2[i] > 0) has.add(t.edgeChrom2[i]); }
      // colours: each chromosome keeps the one it had
      const pal = (k) => Colormaps.rgbToHex(...Colormaps.labelColor(k)), old = t.colors || {}, cols = {};
      for (let k = 1; k <= K; k++) {
        if (Dset.has(k)) continue;
        const c = old[k] || (has.has(k) ? pal(k) : null), nk = f(k);
        if (c && c !== pal(nk)) cols[nk] = c;
      }
      t.colors = cols;
      for (let i = 0; i < t.edges.length; i++) { t.edgeChrom[i] = f(t.edgeChrom[i]); t.edgeChrom2[i] = f(t.edgeChrom2[i]); }
      const remap = (set) => new Set([...(set || [])].filter((k) => !Dset.has(k)).map(f));
      t.hidden = remap(t.hidden);
      t.gone = remap(t.gone);
      t.added = remap(t.added); // rows added with ＋: a deleted one goes, those above move down
      for (let j = 0; j < del.length; j++) if (K - j <= t.n) t.gone.add(K - j); // the numbers left free at the top
      const after = new Set([...has].filter((k) => !Dset.has(k)).map(f));
      let free = 1;
      while (after.has(free)) free++;
      t.active = Dset.has(t.active) ? free : f(t.active); // a deleted active chromosome: the next new one
      if (this.selectedLabel > 0) this.selectedLabel = Dset.has(this.selectedLabel) ? 0 : f(this.selectedLabel);
      if (ui.segChrom > 0) ui.segChrom = Dset.has(ui.segChrom) ? null : f(ui.segChrom);
      if (ui.traceOpen) ui.traceOpen = remap(ui.traceOpen);
      ui.segLastList = null;
      const moved = [...has].filter((k) => !Dset.has(k) && f(k) !== k).sort((a, b) => a - b);
      if (!moved.length) return '';
      const lo = moved[0], hi = moved[moved.length - 1], contiguous = moved.length === hi - lo + 1 && f(hi) - f(lo) === hi - lo;
      return moved.length === 1 ? `chromosome ${lo} is now ${f(lo)}, in the same colour`
        : contiguous ? `chromosomes ${lo}–${hi} are now ${f(lo)}–${f(hi)}, in the same colours`
          : `chromosomes ${moved.join(', ')} are now ${moved.map(f).join(', ')}, in the same colours`;
    },
    /** Delete what is selected (Select mode). */
    traceDeleteSel() {
      const t = this.trace;
      if (!t || !t.sel) return this.toast('Select a segment or link first (Select mode), or pick the Delete tool and click');
      if (t.sel.type === 'edge') this.traceDelete(new Set([t.sel.id]));
      else this.traceDelete(new Set(), new Set([t.sel.id]));
    },
    /**
     * Called when Edit mode is switched on or off. Drops any half-made route, link or stroke. Leaving also drops
     * the selection; entering keeps a segment you were looking at (picked from the table), so you can change it.
     */
    traceEditOff() {
      const t = this.trace;
      const entering = this.tool === 'trace';
      if (t) { t.anchor = null; t.linkFrom = null; t.tip = null; if (!entering) t.sel = null; }
      this.traceStroke = null; this.traceHoverAt = null;
      // the chromosome highlighted in the labels layer by a selection would otherwise stay lit
      if (!entering && this.selectedLabel) { this.selectedLabel = 0; if (this.ui.labelSelected) this.ui.labelSelected(0); }
      this.requestRender();
    },
    /** Number key: choose the active chromosome (and, in Select mode, assign the selected segment). */
    traceDigit(k, shift, button = false) {
      const t = this.trace;
      if (!t) return;
      // While a trace is in progress (being drawn, or selected to extend), the number keys belong to its
      // suggestions and never switch the chromosome; they pick a chromosome again once it is finished (Esc).
      // A click on a row of the table (or the + row) still renumbers the trace in progress.
      const cur = this.tool === 'trace' && t.clickMode === 'trace' ? t.tip : null;
      if (cur && !button && k !== DEL) {
        if (k > 0 && this.traceSuggestAccept(k)) return;
        const s = this.traceSuggestions();
        this.toast(s ? `There is no suggestion ${k}: press ${s.list.length > 1 ? '1–' + s.list.length : '1'} to take ${s.list.length > 1 ? 'one' : 'it'}.`
          : 'A trace is in progress, so the number keys only take suggestions. To pick another chromosome, finish this trace first: Esc, Enter, a double-click, a right-click or the Done button. (Clicking a row in the trace table gives the trace in progress that number.)');
        return;
      }
      if (k === DEL && t.clickMode === 'select') { this.traceDeleteSel(); return; }
      if (k === DEL) { // Delete key outside Select mode: the Erase tool
        t.clickMode = 'erase'; t.anchor = null; t.linkFrom = null; t.tip = null; t.sel = null;
        this.toast('Erase: drag over a trace to erase that part, or click a trace to erase all of it');
        this.ui.refreshTrace(); this.requestRender();
        return;
      }
      if (t.clickMode === 'select' && t.sel && t.sel.type === 'edge') { this.traceAssign(k, shift); return; }
      const tip = t.clickMode === 'trace' ? t.tip : null;
      if (tip && (tip.kind === 'point' || (tip.kind === 'node' && tip.fresh)) && tip.k !== k) {
        // a number while drawing a new trace gives it that chromosome
        if (tip.kind === 'node') { this.traceSnapshot(); recolour(t, tip.own, tip.k, k); }
        tip.k = k; t.active = k;
        this.selectedLabel = k;
        if (tip.kind === 'node') { this.traceReveal(k); this.traceChanged(); } else this.ui.refreshTrace();
        this.requestRender();
        return;
      }
      t.active = k; t.anchor = null; t.linkFrom = null;
      if (k > 0) (t.added || (t.added = new Set())).add(k); // its row shows (empty until traced) and stays until deleted
      this.ui.refreshTrace();
      this.requestRender();
    },
    traceAssign(k, shared) {
      const t = this.trace;
      if (!t || !t.sel) return this.toast('Click a traced segment first (Edit traces mode)');
      if (t.sel.type !== 'edge') return this.toast('Select a segment (not a gap) to assign it');
      this.traceSnapshot();
      const i = t.sel.id;
      if (k === 0) { t.edgeChrom[i] = 0; t.edgeChrom2[i] = 0; }
      else if (shared || t.shared) t.edgeChrom2[i] = t.edgeChrom2[i] === k ? 0 : k;
      else t.edgeChrom[i] = k;
      if (t.edgeChrom2[i] === t.edgeChrom[i]) t.edgeChrom2[i] = 0;
      this.selectedLabel = t.edgeChrom[i];
      this.traceReveal(k);
      this.traceChanged();
    },
    traceClear(k) {
      const t = this.trace;
      if (!t) return;
      this.traceSnapshot();
      for (let i = 0; i < t.edgeChrom.length; i++) {
        if (k == null || t.edgeChrom[i] === k) t.edgeChrom[i] = 0;
        if (k == null || t.edgeChrom2[i] === k) t.edgeChrom2[i] = 0;
      }
      t.anchor = null;
      this.traceChanged();
    },
    traceToggleBridge() {
      const t = this.trace;
      if (!t || !t.sel || t.sel.type !== 'bridge') return this.toast('Select a gap bridge (dashed line) first');
      this.traceSnapshot();
      const b = t.bridges[t.sel.id];
      b.on = b.on === false;
      this.traceChanged();
    },
    /**
     * Renumber by length: chromosomes 1…N from longest to shortest. Each keeps its colour, hidden state, open row and
     * being active (2026-12-16; they used to stay with the numbers, so every chromosome changed colour), as when a
     * delete renumbers (traceCompact). Empty rows added with ＋ go. One undo step brings back numbers and colours.
     */
    traceRenumber() {
      const t = this.trace;
      if (!t) return;
      const prior = this.traceNumbering();
      this.traceSnapshot();
      t.undo[t.undo.length - 1].renum = prior;
      const rows = this.traceSummary().rows.filter((r) => r.nSeg).sort((a, b) => b.length - a.length);
      const map = new Map(rows.map((r, i) => [r.id, i + 1]));
      const pal = (k) => Colormaps.rgbToHex(...Colormaps.labelColor(k)), old = t.colors || {}, cols = {};
      for (const [k, nk] of map) { const c = old[k] || pal(k); if (c !== pal(nk)) cols[nk] = c; }
      t.colors = cols;
      for (let i = 0; i < t.edgeChrom.length; i++) { t.edgeChrom[i] = map.get(t.edgeChrom[i]) || 0; t.edgeChrom2[i] = map.get(t.edgeChrom2[i]) || 0; }
      const remap = (set) => new Set([...(set || [])].map((k) => (k > 0 ? map.get(k) : k)).filter((k) => k != null));
      t.hidden = remap(t.hidden);
      t.added = new Set();
      if (t.active > 0) t.active = map.get(t.active) || this.traceFreeNumber();
      if (this.selectedLabel > 0) this.selectedLabel = map.get(this.selectedLabel) || 0;
      if (this.ui.segChrom > 0) this.ui.segChrom = map.get(this.ui.segChrom) || null;
      if (this.ui.traceOpen) this.ui.traceOpen = remap(this.ui.traceOpen);
      t.hl = null; this.ui.segLastList = null;
      this.traceChanged();
    },
    traceChanged() {
      const t = this.trace;
      t.edits = (t.edits || 0) + 1;   // for "unsaved changes" (App.traceUnsaved)
      this.traceSummary();
      const L = t.labelsLayer;
      this.traceRefreshLabels();
      this.displayChanged(L && this.layers.includes(L) ? L : null);
      this.ui.refreshTrace();
      this.traceSuggestSoon();
      // an edit that closed a homologue into a loop: keep it, or undo it
      const base = t._loopBase;
      t._loopBase = null;
      if (base) {
        const fresh = homologsNow(t).filter((x) => x.loop && !base.has(x.name));
        if (fresh.length) this.traceLoopAsk(fresh);
      }
    },
    /**
     * Ask whether to keep an edit that closed homologues into loops (fresh, from homologs: x.loop). A linear chromosome's
     * axis runs from one end to the other, even in a multivalent, so a loop is almost always a wrong join; but it is
     * the user's call (ring chromosomes exist). Two partners looping together are a looping bivalent. Undo takes back
     * just that edit, as Ctrl+Z would, if nothing was done since.
     */
    async traceLoopAsk(fresh) {
      const t = this.trace, step = t.undo.length, done = new Set(), what = [];
      for (const x of fresh) {
        if (done.has(x)) continue;
        done.add(x);
        const y = fresh.find((z) => !done.has(z) && x.partners.includes(z.name));
        if (y) { done.add(y); what.push(`Chromosome ${x.k}'s trace now closes into a loop: both its homologues, ${x.name} and ${y.name}, run round it with no ends (a looping bivalent).`); }
        else what.push(`Axis ${x.name} now closes into a loop: it runs back into itself, with no ends.`);
      }
      const title = fresh.length === 1 ? `Axis ${fresh[0].name} closes into a loop` : what.length === 1 ? 'A bivalent closes into a loop' : 'This closes loops';
      const keep = await this.ui.confirmDialog(title, what.join('\n\n') + '\n\nA linear chromosome\'s axis runs from one end (telomere) to the other, also in a multivalent, so a loop almost always means a wrong join: an axis taken to the wrong ladder end or rail, or a trace joined to itself. Ring chromosomes do exist, but rarely.\n\nKeep it anyway, or undo this edit?', 'Keep it', 'Undo');
      if (keep) { this.ui.refreshTrace(); return; }
      if (this.trace === t && t.undo.length === step) { this.traceUndo(); this.toast('Undone: the loop is open again'); }
      else this.toast('Not undone: there were edits after it. Ctrl+Z steps back through them', 'warn');
    },
    /**
     * Bring the Chromosomes labels layer (the tube mask filled from the trace) up to date after an edit. Only where
     * segments changed since the last time (added, removed, split, renumbered), with a margin, is filled again and
     * sent to the GPU: on a 2560 × 2560 × 61 stack, refilling, rescanning and re-uploading the whole volume took
     * 1.5–4 s after every click. full: refill everything (the first time, or when the layer was replaced).
     */
    traceRefreshLabels(full = false) {
      // the mask the labels fill: a whole-image layer (maskLayer), or a nucleus's region-sized mask (maskLocal, whose
      // labels go into the labels layer all nuclei share)
      const t = this.trace, L = t && t.labelsLayer, M = t && t.maskLayer, ML = t && t.maskLocal;
      if (!L || !this.layers.includes(L)) return;
      if (!ML && (!M || !M.data || M.data.length !== L.data.length)) return;
      const [W, H, D] = this.dims, prev = t._labels, E = t.edges;
      const chromKey = (i) => t.edgeChrom[i] + ',' + (t.edgeChrom2[i] || 0);
      const state = { data: L.data, chrom: new Map(E.map((e, i) => [e, chromKey(i)])) };
      let K = 1;
      for (let i = 0; i < E.length; i++) K = Math.max(K, t.edgeChrom[i], t.edgeChrom2[i] || 0);
      // the mask inside box R
      const maskIn = (R) => {
        if (M) return this.roiCrop(M.data, R);
        const out = new Uint8Array(R.w * R.h * R.d), b = ML.box;
        if (!ML.data) return out;
        const X0 = Math.max(R.x0, b.x0), X1 = Math.min(R.x0 + R.w, b.x0 + b.w);
        if (X1 <= X0) return out;
        for (let z = Math.max(R.z0, b.z0); z < Math.min(R.z0 + R.d, b.z0 + b.d); z++) for (let y = Math.max(R.y0, b.y0); y < Math.min(R.y0 + R.h, b.y0 + b.h); y++) {
          const s = ((z - b.z0) * b.h + (y - b.y0)) * b.w + (X0 - b.x0);
          out.set(ML.data.subarray(s, s + X1 - X0), ((z - R.z0) * R.h + (y - R.y0)) * R.w + (X0 - R.x0));
        }
        return out;
      };
      if (full || !prev || prev.data !== L.data) {
        if (ML) { // a nucleus: refill its region (and wherever its segments reach outside it)
          t._labels = state;
          return this.traceFillRegion(L, maskIn, this.traceRegionOf(t), null, K);
        }
        L.data = this.tracer.floodLabels(M.data, this.proc.makeCtx(this.dims, this.spacing), E, t.edgeChrom);
        L.range = [0, K]; L.hist = this.computeHist(L); L.version++;
        this.upload(L);
        state.data = L.data; t._labels = state;
        return;
      }
      // the voxels of segments that are new, gone or renumbered: their bounding box
      let x0 = W, y0 = H, z0 = D, x1 = -1, y1 = -1, z1 = -1, any = false;
      const P = W * H, grow = (e) => {
        if (!e.vox) return;
        for (const v of e.vox) { const z = (v / P) | 0, r = v - z * P, y = (r / W) | 0, x = r - y * W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; any = true; }
      };
      E.forEach((e, i) => { if (prev.chrom.get(e) !== chromKey(i)) grow(e); });
      const gone = [];
      for (const e of prev.chrom.keys()) if (!state.chrom.has(e)) { grow(e); gone.push(e); }
      t._labels = state;
      if (!any) return;
      // fill a box a margin larger than that (so neighbouring traces compete for the voxels as in a full fill) and keep
      // the inner part
      const mxy = 6, mz = 3, box = (m, mzz) => {
        const bx0 = Math.max(0, x0 - m), by0 = Math.max(0, y0 - m), bz0 = Math.max(0, z0 - mzz);
        return { x0: bx0, y0: by0, z0: bz0, w: Math.min(W, x1 + m + 1) - bx0, h: Math.min(H, y1 + m + 1) - by0, d: Math.min(D, z1 + mzz + 1) - bz0, W, H, D };
      };
      const R2 = box(2 * mxy, 2 * mz), R1 = box(mxy, mz);
      if (!ML && R2.w * R2.h * R2.d > 0.5 * W * H * D) return this.traceRefreshLabels(true); // most of the image: all of it
      this.traceFillRegion(L, maskIn, R2, R1, K, gone);
    },
    /**
     * Fill the labels inside box R2 from the trace's segments and the mask there (maskIn(R) gives the mask in a box),
     * and write the part inside R1 (default: all of R2) into the labels layer, in place; then update that part on the GPU.
     */
    traceFillRegion(L, maskIn, R2, R1, K, gone = null) {
      const t = this.trace, E = t.edges, [W, H] = this.dims, P = W * H;
      R1 = R1 || R2;
      if (R2.w < 1 || R2.h < 1 || R2.d < 1) return;
      const mask = maskIn(R2), RP = R2.w * R2.h;
      const local = E.map((e) => {
        const out = [];
        if (e.vox) for (const v of e.vox) {
          const z = (v / P) | 0, r = v - z * P, y = (r / W) | 0, x = r - y * W, lx = x - R2.x0, ly = y - R2.y0, lz = z - R2.z0;
          if (lx >= 0 && lx < R2.w && ly >= 0 && ly < R2.h && lz >= 0 && lz < R2.d) out.push(lz * RP + ly * R2.w + lx);
        }
        return { vox: out };
      });
      const lab = this.tracer.floodLabels(mask, { W: R2.w, H: R2.h, D: R2.d }, local, t.edgeChrom);
      // a nucleus's labels (in the layer all nuclei share): written only in its own tube and on its paths (and on the
      // paths of segments just removed), so a neighbouring nucleus whose region overlaps this one keeps its labels there
      const own = !!t.maskLocal;
      if (own) {
        const mark = (e) => {
          if (e.vox) for (const v of e.vox) {
            const z = (v / P) | 0, r = v - z * P, y = (r / W) | 0, x = r - y * W, lx = x - R2.x0, ly = y - R2.y0, lz = z - R2.z0;
            if (lx >= 0 && lx < R2.w && ly >= 0 && ly < R2.h && lz >= 0 && lz < R2.d) mask[lz * RP + ly * R2.w + lx] = 1;
          }
        };
        E.forEach(mark);
        if (gone) gone.forEach(mark);
      }
      for (let z = R1.z0; z < R1.z0 + R1.d; z++) for (let y = R1.y0; y < R1.y0 + R1.h; y++) {
        const s = ((z - R2.z0) * R2.h + (y - R2.y0)) * R2.w + (R1.x0 - R2.x0), d = (z * H + y) * W + R1.x0;
        if (!own) { L.data.set(lab.subarray(s, s + R1.w), d); continue; }
        for (let k = 0; k < R1.w; k++) if (mask[s + k]) L.data[d + k] = lab[s + k];
      }
      L.range = [0, Math.max(L.range ? L.range[1] : 1, K)]; L.version++;
      if (!this.renderer || !this.renderer.updateLabelsRegion(L, R1)) this.upload(L);
    },
    /** The box a nucleus's trace lives in: its mask's box, grown to take in its segments (voxels). */
    traceRegionOf(t) {
      const [W, H, D] = this.dims, P = W * H, b = t.maskLocal && t.maskLocal.box;
      let x0 = b ? b.x0 : W, y0 = b ? b.y0 : H, z0 = b ? b.z0 : D, x1 = b ? b.x0 + b.w - 1 : -1, y1 = b ? b.y0 + b.h - 1 : -1, z1 = b ? b.z0 + b.d - 1 : -1;
      for (const e of t.edges) if (e.vox) for (const v of e.vox) { const z = (v / P) | 0, r = v - z * P, y = (r / W) | 0, x = r - y * W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      if (x1 < x0) return { x0: 0, y0: 0, z0: 0, w: 0, h: 0, d: 0, W, H, D };
      return { x0, y0, z0, w: x1 - x0 + 1, h: y1 - y0 + 1, d: z1 - z0 + 1, W, H, D };
    },
    /** The labels layer was just filled from the trace as it is (a new trace): later edits refresh only what they change. */
    traceLabelsInit() {
      const t = this.trace, L = t && t.labelsLayer;
      if (L) t._labels = { data: L.data, chrom: new Map(t.edges.map((e, i) => [e, t.edgeChrom[i] + ',' + (t.edgeChrom2[i] || 0)])) };
    },
    /**
     * Polylines for overlays: [{pts, color, width, dash}]. t: another trace than the one being edited (another
     * nucleus's, shown alongside): drawn the same, without selection, edit marks or suggestions.
     */
    traceLines(t = this.trace) {
      if (!t || !t.visible) return [];
      const own = t === this.trace;
      // half-made routes/links are only shown while editing; the selection also outside Edit mode (a segment
      // picked from the table to look at; leaving Edit mode clears selections made there)
      const editing = own && this.tool === 'trace', sel = own ? t.sel : null;
      // Trace tool: the selected trace (to extend or join) is outlined like a selection
      const tipSet = editing && t.clickMode === 'trace' && t.tip && t.tip.kind === 'trace' ? new Set(t.tip.edges) : null;
      // drawing order: unassigned pieces underneath, chromosomes over them, the selection on top
      const low = [], high = [], top = [], lineOf = new Map();
      // homologues followed through splits and partner switches, for their colours (only when the trace has unpaired axes)
      const HL = t.edges.some(axOf) ? homologsNow(t) : null;
      t.edges.forEach((e, i) => {
        const k = t.edgeChrom[i], k2 = t.edgeChrom2[i];
        const s1 = isShown(t, k), s2 = k2 > 0 && isShown(t, k2);
        if (!s1 && !s2) return; // hidden
        // highlighted: a segment picked to look at (or the trace being extended), or a chromosome or axis whose row was clicked (t.hl)
        const isSel = (sel && sel.type === 'edge' && sel.id === i) || (tipSet && tipSet.has(i)) || (own && hlHas(t, i));
        // a chromosome's synapsed stretches are drawn as ladders (its two axes as rails), unpaired axes as single thin lines
        const x = axOf(e), out = isSel ? top : k || k2 ? high : low, w = k || !s1 ? (x ? W_AXIS : W_CHROM) : W_MUTED;
        if (isSel || (editing && (i === t.anchor || (t.linkFrom && t.linkFrom.id === i)))) out.push({ pts: e.pts, color: t.active === DEL && !isSel ? '#ec585b' : '#ffffff', width: x ? W_CHROM : w, geo: true, halo: true });
        if (s1) {
          // an unpaired axis in its homologue's shade; a ladder's rails each in its homologue's (homologColor: the
          // chromosome's two shades, or, past a partner switch, the shade of the homologue that came in)
          const L = { pts: e.pts, color: k ? (x ? homologColor(t, HL, i, k, x) : chromColor(k, t)) : t.edgeChain ? chainColor(t.edgeChain[i]) : '#9aa0a6', width: isSel ? w + 0.5 : w, geo: true, ladder: !!(k && !x && this.traceLadders !== false) };
          if (L.ladder) { L.colA = homologColor(t, HL, i, k, 'a'); L.colB = homologColor(t, HL, i, k, 'b'); }
          out.push(L); lineOf.set(i, L);
        }
        if (s2) out.push({ pts: e.pts, color: chromColor(k2, t), width: W_CHROM, geo: true, dash: [3, 4] });
      });
      const atNode = chromsAtNodes(t);
      t.bridges.forEach((b, i) => {
        const [ka, kb] = bridgeChroms(t, b, atNode), c = ka && ka === kb ? ka : 0;
        if (!bridgeShown(t, ka, kb)) return;
        const isSel = sel && sel.type === 'bridge' && sel.id === i;
        const col = b.on === false ? '#ec585b' : c ? chromColor(c, t) : !ka && !kb && t.edgeChain ? chainColor(t.edgeChain[b.ea]) : '#9aa0a6';
        (isSel ? top : c ? high : low).push({ pts: [b.pa, b.pb], color: isSel ? '#ffffff' : col, width: isSel ? 3.5 : (c ? 2.2 : 1.5) + (b.user ? 0.5 : 0),
          dash: b.user ? [9, 3] : b.forced ? [2, 3] : b.linked || b.bright ? [6, 3, 1.5, 3] : [5, 4] });
      });
      // suggestions for the trace being drawn (keys 1–3): the part a key press takes is dashed and bold; the rest
      // of the way the automatic trace goes on (Shift+scroll reaches into it) is thin and fainter still.
      // See-through (2026-12-18, requested): the image under a suggestion is what it is judged by, so its dashes are
      // half transparent, and the dark outline under them (55 % black, wider than the dashes) is gone. It is the same on
      // every slice (solid: no fading with depth), so it never fades to nothing where it runs on into other slices.
      const sg = own ? this.traceSuggestions() : null;
      if (sg) for (let i = sg.list.length - 1; i >= 0; i--) {
        const g = sg.list[i], take = cutAt(g.pts, g.end), rest = cutAt(g.pts.slice().reverse(), Math.max(0, g.full - g.end)).reverse();
        if (g.full - g.end > 0.05) top.push({ pts: rest, color: SUGGEST_COLORS[i], width: 1.2, dash: [2, 4], alpha: 0.4 });
        top.push({ pts: take, color: SUGGEST_COLORS[i], width: 2.4, dash: [7, 4], alpha: 0.5, solid: true });
      }
      const lines = low.concat(high, top);
      // where unpaired axes meet the end of a ladder: drawn from its sides (traceAttach)
      if (this.traceLadders !== false) {
        // A synapsed stretch is drawn segment by segment (one per click), and each segment's sides follow its own point
        // order. Rail a has to stay on one side all along the stretch: the segments meeting end to end (or across a gap
        // link) are walked one way, starting from its lowest-numbered segment, and L.rev marks those whose points run
        // against the walk. traceAttach then flips whole stretches (L.chain), never single segments.
        const up = new Map(), par = new Map();
        const find = (x) => { let p = 0; while (up.get(x) !== x) { p ^= par.get(x); x = up.get(x); } return [x, p]; };
        const unite = (x, y, d) => { const [rx, px] = find(x), [ry, py] = find(y); if (rx === ry) return; const lo = Math.min(rx, ry), hi = Math.max(rx, ry); up.set(hi, lo); par.set(hi, px ^ py ^ d); };
        const ends = new Map(); // node|chromosome -> [[item, 0 if it starts there / 1 if it ends there]]
        const addEnd = (n, k, item, e) => { const key = n + '|' + k; if (!ends.has(key)) ends.set(key, []); ends.get(key).push([item, e]); };
        lineOf.forEach((L, i) => { const e = t.edges[i]; if (!L.ladder || e.a === e.b) return; up.set(i, i); par.set(i, 0); addEnd(e.a, t.edgeChrom[i], i, 0); addEnd(e.b, t.edgeChrom[i], i, 1); });
        if (up.size) t.bridges.forEach((b, bi) => {
          if (b.on === false || b.a === b.b) return;
          const [ka, kb] = bridgeChroms(t, b, atNode);
          if (!(ka > 0) || ka !== kb) return;
          const item = 1e9 + bi; up.set(item, item); par.set(item, 0); addEnd(b.a, ka, item, 0); addEnd(b.b, ka, item, 1);
        });
        // two pieces meeting at a node: one running in and one out keep the walk's direction, two in (or out) do not
        for (const list of ends.values()) if (list.length === 2) unite(list[0][0], list[1][0], list[0][1] === list[1][1] ? 1 : 0);
        const chains = new Map();
        lineOf.forEach((L, i) => {
          if (!up.has(i)) return;
          const [r, p] = find(i);
          if (!chains.has(r)) chains.set(r, { vote: 0, lines: [] });
          L.chain = chains.get(r); L.rev = !!p; L.flip = L.rev; L.chain.lines.push(L);
        });
        const at = new Map();
        lineOf.forEach((L, i) => {
          const e = t.edges[i];
          if (!L.ladder && !(axOf(e) && t.edgeChrom[i] > 0)) return;
          for (const n of [e.a, e.b]) { if (!at.has(n)) at.set(n, { sc: [], ax: [] }); at.get(n)[L.ladder ? 'sc' : 'ax'].push(i); }
        });
        // a point ~0.3 µm along axis segment i from node n: which way it heads, so which rail it leaves from
        const inward = (i, n) => { const e = t.edges[i], P = e.a === n ? e.pts : e.pts.slice().reverse(); return cutAt(P, Math.min(0.3, 0.5 * (e.length || polyLen(P)))).slice(-1)[0]; };
        lines.junctions = [];
        for (const [n, c] of at) {
          if (c.sc.length !== 1 || !c.ax.length || !t.nodes[n]) continue;
          const se = t.edges[c.sc[0]], J = { p: t.nodes[n], scL: lineOf.get(c.sc[0]), scEnd: se.a === n ? 0 : 1, members: [], color: lineOf.get(c.sc[0]).color };
          // r: the rail of this ladder the axis goes on as (its own axis letter, or the rail another chromosome's axis joined)
          for (const i of c.ax) { const e = t.edges[i]; if (e.a === e.b) continue; J.members.push({ L: lineOf.get(i), end: e.a === n ? 0 : 1, ref: inward(i, n), r: e.to && e.to.n === n && t.edgeChrom[i] !== t.edgeChrom[c.sc[0]] ? e.to.r : axOf(e) }); }
          lines.junctions.push(J);
        }
      }
      return lines;
    },
    /** End dots and split rings for overlays; t: another nucleus's trace (no edit marks), as in traceLines. */
    traceEnds(t = this.trace) {
      if (!t || !t.visible || !t.summary) return [];
      const out = [];
      for (const r of t.summary.rows) if (isShown(t, r.id)) for (const n of r.ends) if (t.nodes[n]) out.push({ p: t.nodes[n], color: chromColor(r.id, t) });
      // splits (and where axes pair up again): rings, places to click and go on from like ends
      const kinds = new Map();
      t.edges.forEach((e, i) => {
        const k = t.edgeChrom[i];
        if (!(k > 0) || !isShown(t, k)) return;
        for (const n of [e.a, e.b]) { const key = n + '|' + k; if (!kinds.has(key)) kinds.set(key, { n, k, s: 0, a: 0, b: 0 }); kinds.get(key)[axOf(e) || 's']++; }
      });
      const joined = new Set();
      for (const e of t.edges) if (e.to && axOf(e)) joined.add(e.to.n);
      for (const c of kinds.values()) if (c.s === 1 && c.a <= 1 && c.b <= 1 && (c.a + c.b > 0 || joined.has(c.n)) && t.nodes[c.n]) out.push({ p: t.nodes[c.n], color: chromColor(c.k, t), ring: true });
      if (t !== this.trace) return out; // another nucleus's trace: no edit marks
      if (this.tool === 'trace' && t.linkFrom && t.linkFrom.p) out.push({ p: t.linkFrom.p, color: '#ffffff', big: true });
      // Trace tool: the ends of unassigned pieces too (small, grey), since a click near an end extends or joins
      if (this.tool === 'trace' && t.clickMode === 'trace' && isShown(t, 0)) {
        const deg = new Map(), un = (i) => i >= 0 && i < t.edges.length && !t.edgeChrom[i] && !t.edgeChrom2[i];
        const bump = (n) => deg.set(n, (deg.get(n) || 0) + 1);
        t.edges.forEach((e, i) => { if (un(i)) { bump(e.a); bump(e.b); } });
        const touched = new Set(deg.keys()); // links count as in traceOf (hand links: both nodes on unassigned segments)
        for (const b of t.bridges) if (b.on !== false && (b.user ? touched.has(b.a) && touched.has(b.b) : un(b.ea) && un(b.eb))) { bump(b.a); bump(b.b); }
        for (const [n, d] of deg) if (d !== 2 && t.nodes[n]) out.push({ p: t.nodes[n], color: '#9aa0a6', small: true });
      }
      // Trace tool: where the next stretch starts (the selected trace's ends, the last point, or the start point)
      const tp = this.tool === 'trace' && t.clickMode === 'trace' ? t.tip : null;
      if (tp) {
        const pts = tp.kind === 'trace' ? tp.ends.map((n) => t.nodes[n]) : [tp.kind === 'node' ? t.nodes[tp.node] : tp.p];
        for (const p of pts) if (p) out.push({ p, color: '#ffffff', big: true });
        // tracing an axis: where its partner is (Tab goes on from there; F pairs the two up there)
        if (tp.kind === 'node' && tp.ax) {
          const f = tipFork(t, tp.k, tp.node, tp.ax), m = f != null ? walkAxis(t, tp.k, f, otherAx(tp.ax)).node : null;
          if (m != null && m !== tp.node && t.nodes[m]) out.push({ p: t.nodes[m], color: '#ffffff' });
        }
      }
      // the suggestions' numbers, at their ends
      const sg = this.traceSuggestions();
      if (sg) sg.list.forEach((g, i) => { const e = cutAt(g.pts, g.end); out.push({ p: e[e.length - 1], color: SUGGEST_COLORS[i], label: String(i + 1) }); });
      return out;
    },
    /** The segment or link under a click. Hidden ones cannot be hit (nothing can while all traces are hidden). */
    traceHit(proj, x, y) {
      const t = this.trace;
      if (!t) return null;
      if (!t.visible) { if (this.tool === 'trace') this.toast('Traces are hidden — press T (or click the eye at the top of the trace table) to see and click them'); return null; }
      if (!t.hidden || !t.hidden.size) return this.tracer.hitTest(t, proj, x, y, 9);
      const atNode = chromsAtNodes(t);
      return this.tracer.hitTest(t, proj, x, y, 9, (i) => edgeShown(t, i), (i) => bridgeShown(t, ...bridgeChroms(t, t.bridges[i], atNode)));
    },
    /** Show or hide one chromosome (0 = the unassigned pieces): its lines, ends and colour in the labels layer. */
    traceSetShown(k, on) {
      const t = this.trace;
      if (!t) return;
      if (!t.hidden) t.hidden = new Set();
      if (on) t.hidden.delete(k); else t.hidden.add(k);
      if (!on && t.sel && ((t.sel.type === 'edge' && !edgeShown(t, t.sel.id)) || t.sel.type === 'bridge')) t.sel = null;
      this.traceVisChanged();
    },
    /** Show only chromosome k (k = null: show everything). */
    traceShowOnly(k) {
      const t = this.trace;
      if (!t) return;
      t.visible = true;
      t.hidden = new Set();
      if (k != null) {
        for (const r of t.summary ? t.summary.rows : []) if (r.id !== k) t.hidden.add(r.id);
        for (let c = 1; c <= t.n; c++) if (c !== k) t.hidden.add(c);
        t.hidden.add(0);
        t.sel = null;
      }
      this.traceVisChanged();
    },
    traceToggleVisible() {
      const t = this.trace;
      if (!t) return;
      t.visible = !t.visible;
      this.traceVisChanged();
      this.toast(t.visible ? 'Traces shown' : 'Traces hidden — press T (or the eye at the top of the trace table) to show them again');
    },
    /**
     * An edit for chromosome k (0 = unassigning) makes sure you can see its result: it shows the traces
     * and that chromosome. Returns true when that changed what is shown (callers then redraw).
     */
    traceReveal(k) {
      const t = this.trace;
      if (!t) return false;
      const was = t.visible && !(t.hidden && t.hidden.has(k));
      t.visible = true;
      if (t.hidden && k >= 0) t.hidden.delete(k);
      return !was;
    },
    traceVisChanged() {
      this.displayVersion++; // slice views cache their image layers; the labels layer follows the hidden set
      this.ui.refreshTrace();
      this.requestRender();
    },
    /** Hidden chromosomes as a bit mask (bit k−1 for chromosome k ≤ 32) for the 3D labels layer. */
    traceHideMask(L) {
      const t = this.trace;
      if (!t || !t.hidden || !t.hidden.size || t.labelsLayer !== L) return 0;
      let m = 0;
      for (const k of t.hidden) if (k >= 1 && k <= 32) m |= 1 << (k - 1);
      return m >>> 0;
    },
    /** Hidden chromosome numbers for drawing a labels layer on slices (null if none apply to it). */
    traceHiddenFor(L) {
      const t = this.trace;
      return t && t.hidden && t.hidden.size && t.labelsLayer === L ? t.hidden : null;
    },
    /**
     * Chromosome k's colour, picked in the chromosome table (#rrggbb; null or the palette's own: back to the palette).
     * It colours its lines, ends, axes and its part of the Chromosomes layer, and is saved with the traces (the paths'
     * colours in .traces). o.live: while the picker is still open (the table is not rebuilt under it); o.from: the
     * colour when the picker opened, so trying colours and going back to it leaves nothing unsaved.
     */
    traceSetColor(k, hex, o = {}) {
      const t = this.trace;
      if (!t || !k) return;
      if (!t.colors) t.colors = {};
      const was = t.colors[k] || null, pal = Colormaps.rgbToHex(...Colormaps.labelColor(k));
      hex = hex ? String(hex).toLowerCase() : null;
      if (!hex || hex === pal) delete t.colors[k]; else t.colors[k] = hex;
      const now = t.colors[k] || null;
      if (now !== was || !o.live) {
        this.displayVersion++; // slice views cache the labels layer's colours
        this.requestRender();
      }
      if (o.live) return;
      if (now !== (o.from !== undefined ? o.from : was)) t.edits = (t.edits || 0) + 1; // unsaved (App.traceUnsaved)
      this.ui.refreshTrace();
    },
    /** Picked chromosome colours that apply to labels layer L on slices ({ k: '#rrggbb' }), or null. */
    traceColorFor(L) {
      const t = this.trace;
      return t && t.colors && t.labelsLayer === L && Object.keys(t.colors).length ? t.colors : null;
    },
    /** The same for the 3D labels layer: { mask: bit k−1 for chromosome k ≤ 32, rgb: 32 × [r, g, b] }, or null. */
    traceColorUniforms(L) {
      const cols = this.traceColorFor(L);
      if (!cols) return null;
      let mask = 0;
      const rgb = new Float32Array(96);
      for (const [key, hex] of Object.entries(cols)) {
        const k = +key;
        if (k < 1 || k > 32) continue;
        mask |= 1 << (k - 1);
        rgb.set(Colormaps.hexToRgb(hex), 3 * (k - 1));
      }
      return { mask: mask >>> 0, rgb };
    },
  });

  // ------------------------------------------------------------------ drawing helpers
  /** A trace point (µm) on a slice view of axis ax: [across, down, depth] in voxels. */
  const sliceMap = (app, ax) => {
    const [sx, sy, sz] = app.spacing;
    return (p) => (ax === 'xy' ? [p[0] / sx, p[1] / sy, p[2] / sz] : ax === 'xz' ? [p[0] / sx, p[2] / sz, p[1] / sy] : [p[2] / sz, p[1] / sy, p[0] / sx]);
  };
  /** Draw traces on a slice view: the one being edited, with what editing shows. */
  window.drawTraceOverlay = function (view, ctx) {
    const app = view.app;
    if (!app.trace) return; // with traces hidden, lines and ends are empty but a Guide stroke is still drawn
    drawTracePaths(view, ctx, app.traceLines(), app.traceEnds());
    const ax = view.axis, map = sliceMap(app, ax);
    ctx.save();
    // guide stroke being painted: the band it will re-trace in, and its centre line
    // Trace tool: a dashed line from where the next stretch starts to the mouse
    const tp = app.trace.tip, hv = app.traceHoverAt;
    if (tp && hv && hv.view === view && app.tool === 'trace' && app.trace.clickMode === 'trace') {
      const [hx, hy] = view.toScreen(hv.u, hv.v);
      const starts = tp.kind === 'trace' ? tp.ends.map((n) => app.trace.nodes[n]) : [tp.kind === 'node' ? app.trace.nodes[tp.node] : tp.p];
      let best = null;
      for (const p of starts) {
        if (!p) continue;
        const a = map(p), [x, y] = view.toScreen(a[0] + 0.5, a[1] + 0.5), d = Math.hypot(x - hx, y - hy);
        if (!best || d < best.d) best = { x, y, d };
      }
      if (best) {
        ctx.globalAlpha = 0.85; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(best.x, best.y); ctx.lineTo(hx, hy); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    // Erase: the eraser's reach around the mouse
    if (hv && hv.view === view && app.tool === 'trace' && app.trace.clickMode === 'erase') {
      const [hx, hy] = view.toScreen(hv.u, hv.v);
      ctx.globalAlpha = 0.9; ctx.strokeStyle = toolColor(DEL); ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.arc(hx, hy, app.traceEraseR(), 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
    }
    const st = app.traceStroke;
    if (st && st.view === view && st.pts.length > 1) {
      const sc = st.pts.map(([u, v]) => view.toScreen(u, v));
      const line = () => { ctx.beginPath(); sc.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
      ctx.globalAlpha = 0.3; ctx.strokeStyle = st.erase ? toolColor(DEL) : toolColor(app.trace.active);
      ctx.lineWidth = Math.max(4, 2 * st.R * view.zoom); line();
      ctx.globalAlpha = 0.9; ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; ctx.setLineDash([4, 3]); line(); ctx.setLineDash([]);
    }
    // Trace tool: what the keys do now, along the bottom of the XY view
    const hint = ax === 'xy' && app.traceHint ? app.traceHint() : '';
    if (hint) {
      ctx.globalAlpha = 1; ctx.setLineDash([]);
      ctx.font = '12px Lato, Segoe UI, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const W = view.host.clientWidth, H = view.host.clientHeight, pad = 7, LH = 17;
      // clear of the scale bar in the bottom-right corner; in a narrow view on two lines rather than cut short
      const room = Math.max(120, W - 24 - 2 * pad - (app.showScaleBar ? 128 : 0));
      const lines = [];
      let line = '';
      for (const word of hint.split(' ')) {
        const t = line ? line + ' ' + word : word;
        if (line && ctx.measureText(t).width > room) { lines.push(line); line = word; } else line = t;
      }
      if (line) lines.push(line);
      if (lines.length > 3) { let last = lines[2] + ' ' + lines.slice(3).join(' '); while (last.length > 4 && ctx.measureText(last + '…').width > room) last = last.slice(0, -1); lines.length = 2; lines.push(last + '…'); }
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 2 * pad, bh = 22 + (lines.length - 1) * LH;
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(8, H - 10 - bh, w, bh);
      ctx.fillStyle = '#ffffff';
      lines.forEach((l, i) => ctx.fillText(l, 8 + pad, H - 10 - bh + 11 + i * LH));
    }
    ctx.restore();
  };
  /**
   * A trace's lines and ends (traceLines / traceEnds, of the trace being edited or another nucleus's) on a slice view.
   * Parts within ±depth µm of the plane are drawn solid; further away they fade to `floor` over two more depths (and get
   * thinner), so the slice's own tracks stand out. Lines marked solid (the suggestion a key press takes, drawn
   * see-through) do not fade with depth: they keep their own alpha on every slice.
   * Only what is inside the clipping box, as in 3D.
   */
  window.drawTracePaths = function (view, ctx, lines, ends) {
    const app = view.app, [sx, sy, sz] = app.spacing, ax = view.axis, idx = view.index;
    const proj = isProjected(app, ax), map = sliceMap(app, ax);
    const spD = ax === 'xy' ? sz : ax === 'xz' ? sy : sx;
    const depth = traceDepth(app), floor = 0.12;
    const alphaOf = (m) => {
      if (proj) return 1;
      const d = Math.abs(m[2] - idx) * spD;
      return d <= depth ? 1 : Math.max(floor, 1 - ((d - depth) / (2 * depth)) * (1 - floor));
    };
    const segs = [], scr = (p) => { const m = map(p); return view.toScreen(m[0] + 0.5, m[1] + 0.5); };
    window.traceScale(view.zoom); // trace widths follow this view's zoom (px per µm)
    // unpaired axes start from the rails of the ladder they leave (o0 / o1: screen offsets at their first / last point)
    traceAttach(lines.junctions, scr, SIDE_PROJ); // sides as decided in XY (traceSideProj), the same in every view
    // Each line is drawn in runs: stretches inside the clipping box (as in 3D) whose fade (alpha, in steps of 0.05)
    // is the same, each as one path. s0: screen distance along the line where the run starts (ladder rungs).
    for (const l of lines) {
      const pts = traceDensify(l, scr), S = pts.map(scr);
      if (l.o0 || l.o1) traceTaper(S, l);
      let run = null, acc = 0, sa = null, aa = 0, ain = false;
      for (let i = 0; i < pts.length; i++) {
        const ab = l.solid ? 1 : alphaOf(map(pts[i])), bin = app.inClipBox(pts[i]), sb = S[i];
        if (i > 0) {
          const q = Math.round(((aa + ab) / 2) * 20) / 20;
          if (ain && bin) {
            if (!run || run.alpha !== q) { run = { l, alpha: q, pts: [sa], s0: acc }; segs.push(run); }
            run.pts.push(sb);
          } else run = null;
          acc += Math.hypot(sb[0] - sa[0], sb[1] - sa[1]);
        }
        sa = sb; aa = ab; ain = bin;
      }
    }
    segs.sort((p, q) => p.alpha - q.alpha); // faded parts underneath, in-plane parts on top
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of segs) {
      const l = s.l, P = s.pts;
      ctx.globalAlpha = s.alpha * (l.alpha != null ? l.alpha : 1);
      const lw = lineW(l);
      ctx.strokeStyle = l.color; ctx.lineWidth = lw * (s.alpha < 1 ? 0.55 + 0.45 * s.alpha : 1); ctx.setLineDash(l.dash || []);
      if (l.ladder) { strokeLadder(ctx, P, s.s0, ctx.lineWidth, ladderGap(lw), ladderRails(l)); continue; }
      ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]);
      for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // where axes leave a ladder: a bar across its end, in place of the end dot or split ring there
    const atBar = new Set();
    for (const J of lines.junctions || []) if (J.bar && app.inClipBox(J.p)) atBar.add(J.p);
    traceBars(ctx, (lines.junctions || []).filter((J) => atBar.has(J.p)), (J) => alphaOf(map(J.p)));
    for (const e of ends) {
      if (!app.inClipBox(e.p)) continue;
      if (atBar.has(e.p) && !e.big && !e.label) continue;
      const a = map(e.p), [x, y] = view.toScreen(a[0] + 0.5, a[1] + 0.5), al = alphaOf(a);
      if (e.label) { drawNumberBadge(ctx, x, y, e.color, e.label, Math.max(0.6, al)); continue; }
      if (e.ring) { // a split (or where the axes pair up again): a ring, clickable like an end
        ctx.globalAlpha = al; ctx.fillStyle = '#000'; ctx.strokeStyle = e.color; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(x, y, al < 1 ? 3.5 : 5, 0, 6.2832); ctx.fill(); ctx.stroke();
        ctx.lineWidth = 1;
        continue;
      }
      ctx.globalAlpha = e.small ? 0.8 * al : al;
      ctx.fillStyle = e.color; ctx.strokeStyle = '#000';
      ctx.beginPath(); ctx.arc(x, y, e.big ? 6.5 : e.small ? (al < 1 ? 2 : 3) : al < 1 ? 3 : 4.5, 0, 6.2832); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  };
  /** The XY panel shows a max projection only in the single-slice view (Ortho always shows planes). */
  // a view shows a max projection: Slice's XY (projectXY), or every Ortho pane along its own depth (projectOrtho)
  window.isProjected = (app, axis) => (app.view === 'ortho' ? !!app.projectOrtho : axis === 'xy' && !!app.projectXY && app.view === 'xy');
  /** Half-thickness (µm) of the slab around a slice whose traces are drawn solid. */
  // default 1.5 µm, the slider's maximum (it was 0.15; changed 2026-12-16, requested). On a single slice it also sets
  // how far from the slice traces can be clicked (traceProjector) and how far in depth a Guide stroke follows: ±3 × it
  window.traceDepth = (app) => (app.traceDepth > 0 ? app.traceDepth : 1.5);
  /** Screen projector for hit-testing on a slice view (only nearby parts unless projecting). */
  window.traceProjector = function (view) {
    const app = view.app, [sx, sy, sz] = app.spacing, ax = view.axis, idx = view.index;
    const proj = isProjected(app, ax);
    const spD = ax === 'xy' ? sz : ax === 'xz' ? sy : sx;
    const reach = Math.max(0.3, 3 * traceDepth(app)); // only clearly visible parts are clickable
    return (p) => {
      const m = ax === 'xy' ? [p[0] / sx, p[1] / sy, p[2] / sz] : ax === 'xz' ? [p[0] / sx, p[2] / sz, p[1] / sy] : [p[2] / sz, p[1] / sy, p[0] / sx];
      if (!proj && Math.abs(m[2] - idx) * spD > reach) return null;
      if (!app.inClipBox(p)) return null;   // hidden outside the clipping box, so not clickable
      return view.toScreen(m[0] + 0.5, m[1] + 0.5);
    };
  };

  // ------------------------------------------------------------------ UI panel
  Object.assign(UI.prototype, {
    buildTraceSection() {
      const app = this.app;
      this.anaForms.trace = new OpForm(this, ANALYSIS_DEFS.trace, { noDesc: true, applyLabel: 'Trace chromosomes', onApply: (inp, p) => app.runTrace(inp, p) });
      this.traceRes = h('div', { class: 'result' });
      // Tracing by hand comes first (the toolbar); the automatic pipeline (experimental) is folded away at the bottom
      const auto = h('details', { class: 'moretools trace-auto' },
        explain(h('summary', null, 'Automatic tracing'), 'Experimental. Separates N tangled tracks such as synaptonemal complexes (ZYP1, SYCP1) at pachytene. Give it the raw image: it builds a ridge mask, skeletonises it and joins the pieces through crossings and gaps.\n\n' +
          'Sparse nuclei are separated automatically; for dense ones it finds the confident track pieces and you assemble them with Trace or Paint. Experimental: check everything it gives. Traces drawn by hand are kept, and its pieces are added unassigned.'),
        this.anaForms.trace.el);
      // (Its ⓘ also holds what was under the "Assemble & correct" heading, which went on 2026-12-16; opening and saving
      // traces moved to the I/O tab.)
      return h('details', { class: 'section', open: true },
        explain(h('summary', null, 'Chromosome tracing'), 'Synaptonemal complexes, or any filaments. The toolbar at the top: ✎ switches editing on and off (with no trace yet, it starts one by hand); then the click actions, Trace, Erase and Select, and Guide (plus Paint and Route when the trace has automatic or unassigned pieces). Hover over each for what it does. Opening and saving .traces files (Fiji SNT) is in the I/O tab.\n\n' +
          'Trace follows the image between clicks. Where chromosomes are crowded, click every 2–3 µm and at sharp turns: clicks further apart may cut across to a neighbouring track (Ctrl+Z and click a point in between). Click near a trace\'s end to extend it, or two ends to join them.\n\n' +
          'On a single slice a click snaps to the track within ±0.2 µm of the slice; on the max projection it takes the brightest depth. Editing from 3D shows an XY max projection; switch to Ortho or 3D to check crossings in depth.\n\n' +
          'Click a row of the table to highlight that chromosome (Ctrl / Shift+click: several), or an axis under ▸; with editing on, Delete deletes it. Unassign (0) takes segments off their chromosome but keeps them in the trace, muted; Erase removes them from the trace altogether.\n\n' +
          'Automatic tracing, at the bottom of this section, is experimental.'),
        this.traceRes, auto);
    },
    /**
     * The tracing toolbar, at the top of the section (2026-12-16): ✎ switches editing on and off (with no trace yet it
     * starts one by hand), then the click actions as icons, what each does in its hover text. Picking a click action
     * with editing off switches editing on with it. Paint and Route only when the trace has pieces (tracePieces).
     */
    traceToolBar() {
      const app = this.app, t = app.trace, editing = app.tool === 'trace';
      const bar = h('div', { class: 'tool-bar', role: 'toolbar', 'aria-label': 'Tracing tools' });
      const btn = (icon, label, tip, on, onclick, off) => { const b = h('button', { type: 'button', class: 'tool-ic' + (on ? ' on' : ''), title: tip, 'aria-label': label, 'aria-pressed': String(!!on), disabled: off || null, onclick }); b.innerHTML = icon; return b; };
      if (!t) {
        // no trace yet: ✎ and Trace start one by hand; the rest wait for something to work on
        const start = 'starts a trace by hand on the SC channel (ZYP1): click points along a chromosome, and the stretch between clicks follows the image. To work on traces made in Fiji SNT, open their .traces file in the I/O tab.';
        bar.append(btn(TOOL_ICON.edit, 'Trace by hand', 'Trace by hand: ' + start, false, () => app.traceStartManual()), h('span', { class: 'tool-sep' }));
        MODES.forEach(([m, l, tip]) => bar.append(m === 'trace' ? btn(TOOL_ICON[m], l, l + ': ' + start, false, () => app.traceStartManual()) : btn(TOOL_ICON[m], l, l + ': ' + tip + ' (Nothing traced yet.)', false, null, true)));
        bar.append(h('span', { class: 'tool-sep' }), btn(TOOL_ICON.guide, 'Guide', 'Guide: ' + MORE_MODES[0][2] + ' (Nothing traced yet.)', false, null, true));
        return bar;
      }
      bar.append(btn(TOOL_ICON.edit, editing ? 'Stop editing' : 'Edit traces', editing ? 'Editing: click tracks in any view. Click here to stop (Esc only lets go of what you are in the middle of).' : 'Edit traces: switch editing on, with the click action picked on the right.', editing, () => this.toggleTraceEdit()));
      bar.append(h('span', { class: 'tool-sep' }));
      const pick = (m) => {
        if (app.tool === 'trace') return this.tracePickMode(m);
        t.clickMode = m; t.anchor = null; t.linkFrom = null; t.tip = null; if (m !== 'select') t.sel = null;
        this.toggleTraceEdit();
      };
      // with editing off, the click action ✎ goes back to is outlined (.cur)
      const tool = ([m, l, tip]) => {
        const b = btn(TOOL_ICON[m], l, l + ': ' + tip + (editing ? '' : ' (Switches editing on.)'), editing && t.clickMode === m, () => pick(m));
        if (!editing && t.clickMode === m) b.classList.add('cur');
        return b;
      };
      MODES.forEach((d) => bar.append(tool(d)));
      const more = MORE_MODES.filter(([m]) => m === 'guide' || tracePieces(t) || t.clickMode === m);
      bar.append(h('span', { class: 'tool-sep' }));
      more.forEach((d) => bar.append(tool(d)));
      return bar;
    },
    /** Switch the click action while editing. */
    tracePickMode(m) {
      const app = this.app, t = app.trace;
      t.clickMode = m; t.anchor = null; t.linkFrom = null; t.tip = null; app.traceHoverAt = null;
      if (m !== 'select') t.sel = null;
      // (the view stays as it is: until 2026-12-17 picking Guide, Trace or Erase in 3D switched to Slice)
      this.refreshTrace(); app.requestRender();
    },
    refreshTrace() {
      const app = this.app, t = app.trace, host = this.traceRes;
      if (!host) return;
      host.innerHTML = '';
      host.append(this.traceToolBar());
      this.refreshTraceIO();
      if (!t) return;
      const S = t.summary || app.traceSummary();
      // the active chromosome: what new traces and Paint go to (the number of a new trace being drawn, while it is)
      const activeK = app.traceDrawingNew() ? t.tip.k : t.active;
      // the rows: chromosomes with segments, and those added with ＋ New chromosome or a number key (t.added), empty
      // until traced, which stay until deleted. Which one is active does not add or take away a row: it used to
      // show the active one while empty, so a file without chromosome 1 (active by default) had an empty row 1 that
      // vanished as soon as another row was clicked (2026-12-16, reported). The expected number (t.n) is only in the
      // summary line.
      const added = t.added || new Set();
      const rows = S.rows.filter((r) => r.nSeg || added.has(r.id));
      for (const k of added) if (k > 0 && !rows.some((r) => r.id === k)) rows.push({ id: k, length: 0, unA: 0, unB: 0, nSeg: 0, nGap: 0, gapLen: 0, nEnds: 0, rel: 0, status: 'empty' });
      rows.sort((a, b) => a.id - b.id);
      const found = rows.filter((r) => r.nSeg).length;
      const issues = S.rows.filter((r) => r.status !== 'ok' && (r.nSeg || (t.mode === 'exact' && r.id <= t.n)));
      const forced = t.bridges.filter((b) => b.forced && b.on !== false).length;
      // one summary line (the rest in its tooltip): chromosomes found, SC length, unassigned, where the trace came from,
      // and how many rows need checking (each row's status says why)
      const issueText = (r) => `Chromosome ${r.id}: ${r.status === 'empty' ? 'no segments' : r.status}${r.nEnds !== 2 && r.status !== 'empty' ? ' (' + r.nEnds + ' ends)' : ''}`;
      const origin = t.mode === 'imported' ? `${t.nPaths} path${t.nPaths === 1 ? '' : 's'} from ${t.source}`
        : t.mode === 'manual' ? `${t.edges.length} segment${t.edges.length === 1 ? '' : 's'} drawn by hand on ${t.source || 'the image'}`
          : `Track width ${fmtNum(t.params.width)} µm, gaps ≤ ${fmtNum(t.params.maxGap)} µm bridged` + (t.bridges.some((b) => b.linked) ? ', ' + t.bridges.filter((b) => b.linked).length + ' longer along faint ridges' : '') + (t.bridges.some((b) => b.bright) ? ', ' + t.bridges.filter((b) => b.bright).length + ' where the image stays bright' : '') +
            (t.bridges.some((b) => b.user && b.on !== false) ? ', ' + t.bridges.filter((b) => b.user && b.on !== false).length + ' linked by hand' : '');
      const unWhat = t.mode === 'exact' ? 'skeleton not in any track' : t.mode === 'imported' ? 'paths without a chromosome' : t.mode === 'manual' ? 'drawn segments without a chromosome' : t.nChains + ' confident pieces in total';
      host.append(h('div', { class: 'trace-sum', title: [
        `${found} of ${t.n} chromosomes traced · ${fmtNum(S.total)} µm of SC, mean ${fmtNum(S.total / Math.max(1, found))} µm`,
        `Unassigned: ${fmtNum(S.unassigned)} µm (${unWhat})`, origin, 'Tracer ' + (t.version || 'unknown (old build)'),
        ...issues.map(issueText)].join('\n') },
        h('span', null, h('b', null, found + '/' + t.n), ' chromosomes'),
        h('span', null, h('b', null, fmtNum(S.total)), ' µm SC'),
        h('span', null, fmtNum(S.unassigned) + ' µm unassigned'),
        t.mode === 'imported' ? h('span', null, t.nPaths + ' path' + (t.nPaths === 1 ? '' : 's')) : null,
        issues.length ? h('span', { class: 'warn' }, '⚠ ' + issues.length + ' to check') : null));
      // (how imported paths are numbered, and how tracing by hand works: README, not the panel)
      if (t.mode !== 'imported' && t.mode !== 'manual' && t.mode !== 'exact') {
        host.append(h('div', { class: 'infobox' }, `Dense nucleus: too many contacts to separate all ${t.n} chromosomes automatically with confidence, so nothing was forced. The ${t.n} longest confident tracks are numbered as a start; the other pieces are shown in muted colours. Join pieces with Trace (click one piece, then the next: they are joined along the image and take the first one's number), trace missing stretches by clicking points, cut wrong joins with Erase, or number whole pieces with Paint.`));
      }
      // warnings that are not about one row (those show in its Status)
      const warn = [...(t.warnings || [])];
      // homologues closed into loops (homologs: x.loop): a linear chromosome cannot, so most likely a wrong join
      const loops = t.edges.length ? homologsNow(t).filter((x) => x.loop) : [];
      if (loops.length) warn.push(`${loops.length === 1 ? 'Axis ' + loops[0].name + ' closes' : 'Axes ' + loops.map((x) => x.name).join(', ') + ' close'} into a loop, with no ends. A linear chromosome cannot, so check ${loops.length === 1 ? 'its' : 'their'} joins (▸ on the row shows the axes; ⚠ marks it).`);
      if (forced) warn.push(`${forced} long or sharply bent gap bridge${forced > 1 ? 's were' : ' was'} needed (dotted) — worth checking`);
      if (warn.length) host.append(h('div', { class: 'warnbox' }, warn.map((w) => h('div', null, w))));
      if (t.version !== app.tracer.VERSION) host.append(h('div', { class: 'warnbox' }, 'The tracing engine is out of date: close and reopen the app (or press Ctrl+R), then trace again.'));
      const tbody = h('tbody');
      // show/hide eye per chromosome (and for the unassigned pieces); a click on it does not select the row
      const eye = (k, what) => {
        const on = isShown(t, k);
        const b = h('button', { type: 'button', class: 'eyebtn' + (on ? '' : ' off'), 'aria-pressed': String(on), 'aria-label': (on ? 'Hide ' : 'Show ') + what,
          title: (on ? 'Shown: click to hide ' : 'Hidden: click to show ') + what + ' in all views (lines, ends' + (k ? ' and its colour in the Chromosomes layer' : '') + ')',
          onclick: (ev) => { ev.stopPropagation(); app.traceSetShown(k, !on); } });
        b.innerHTML = on ? EYE_SVG : EYE_OFF_SVG;
        return h('td', { class: 'eye' }, b);
      };
      // Multivalents (2026-12-17, requested): chromosomes joined by a partner switch are one row, "1 + 2", with one
      // cartoon of the whole multivalent; ▸ opens its chromosomes (each its own row as before: colour, eye, number) and
      // its homologues. Each top-level entry is a chromosome ({ r }) or a multivalent ({ g: its chromosomes, rs: their rows }),
      // at its lowest chromosome's place. The open state of a multivalent is kept under its lowest number.
      const multi = multivalents(t), entries = [];
      for (const r of rows) {
        const g = multi.get(r.id);
        if (!g) entries.push({ r, key: r.id });
        else if (g[0] === r.id) entries.push({ g, rs: g.map((k) => rows.find((q) => q.id === k)).filter(Boolean), key: r.id });
      }
      // rows open into their axes (homologues, followed through splits and joins); computed only when one is open
      if (!this.traceOpen) this.traceOpen = new Set();
      const anyOpen = entries.some((en) => this.traceOpen.has(en.key));
      // the homologues each open row lists (a multivalent's: all that run on any of its chromosomes), and their strips
      const homologsOpen = new Map(), strips = new Map();
      if (anyOpen) {
        const H = homologsNow(t);
        for (const en of entries) {
          if (!this.traceOpen.has(en.key)) continue;
          const g = en.g || [en.r.id], list = H.filter((x) => x.traces.some((k) => g.includes(k)));
          homologsOpen.set(en.key, list);
          for (const x of list) if (!strips.has(x)) strips.set(x, homologStrip(t, x, H));
        }
      }
      // The length bar: the chromosome along its length (chromLayout), to one scale (the longest chromosome). Synapsed
      // stretches are two abutting rails, a over b, each in its homologue's shade; where its axes are apart (a bubble in the middle, or a fork at an end) they
      // are two thin lines, flush with the bar's top (a, lighter shade) and bottom (b, darker), each as long as it is;
      // pieces of a chromosome in several follow with a small gap. It is also the chromosome's colour control: a click
      // opens the colour picker, a right-click goes back to the palette's colour; neither selects the row.
      const layouts = new Map(rows.map((r) => [r.id, r.nSeg ? chromLayout(t, r.id) : []]));
      const span = (blk) => (blk.gap ? 0 : blk.syn != null ? blk.syn : Math.max(blk.a, blk.b));
      const rawMax = Math.max(1e-6, ...[...layouts.values()].map((L) => L.reduce((s, b) => s + span(b), 0)));
      const GAP = 0.025 * rawMax; // between pieces
      // a multivalent's lanes (laneLayout), to the same scale
      const lanesOf = new Map();
      for (const en of entries) if (en.g) lanesOf.set(en.key, laneLayout(t, en.g, GAP));
      const maxLen = Math.max(1e-6, ...[...layouts.values()].map((L) => L.reduce((s, b) => s + (b.gap ? GAP : span(b)), 0)), ...[...lanesOf.values()].map((M) => M.width),
        ...[...strips.values()].map((S) => S.reduce((s, blocks, j) => s + (j ? GAP : 0) + blocks.reduce((q, b) => q + b.len, 0), 0)));
      const pc = (v) => (100 * Math.min(1, v / maxLen)).toFixed(2) + '%';
      // colours from each piece's own data: a synapsed stretch in its chromosome's colour, an unpaired line in its
      // homologue's shade (so after a partner switch it is the homologue's, as in the views); k: the row's chromosome
      const paint = (el, k) => {
        const HC = t.edges.some(axOf) ? homologsNow(t) : null;
        const lineCol = (s, x) => (s.dataset.e != null ? homologColor(t, HC, +s.dataset.e, +s.dataset.ek, x) : railColor(+s.dataset.ek || k, x, t));
        // a synapsed stretch as two abutting halves, rail a over rail b, each its homologue's shade (2026-12-17,
        // requested: a solid block in the chromosome's colour hid which homologues pair there after a partner switch)
        for (const s of el.querySelectorAll('.syn')) s.style.background = s.dataset.x ? lineCol(s, s.dataset.x) : chromColor(+s.dataset.k || k, t);
        for (const s of el.querySelectorAll('.stub')) s.style.borderColor = chromColor(k, t);
        for (const s of el.querySelectorAll('.una')) s.style.background = lineCol(s, 'a');
        for (const s of el.querySelectorAll('.unb')) s.style.background = lineCol(s, 'b');
      };
      // the blocks of a layout into a bar element
      const drawBar = (el, L, k) => {
        let x = 0;
        const line = (cls, b, xx, w) => { const s = h('i', { class: cls, style: { left: pc(xx), width: pc(w) } }); if (b['e' + cls.slice(-1)] != null) s.dataset.e = b['e' + cls.slice(-1)]; s.dataset.ek = b['k' + cls.slice(-1)] || k; return s; };
        for (const b of L) {
          if (b.gap) { x += GAP; continue; }
          if (b.syn != null) {
            if (b.syn > 0) for (const r of ['a', 'b']) {
              const s = h('i', { class: 'syn s' + r, style: { left: pc(x), width: pc(b.syn) } });
              s.dataset.k = b.k || k; s.dataset.x = r; s.dataset.ek = b.k || k;
              if (b.e != null) s.dataset.e = b.e;
              el.append(s);
            }
            x += b.syn; continue;
          }
          // a bubble: both axes join the two synapsed stretches, so both lines run the whole way between them (as
          // long as the longer one); a fork: each line as long as its axis, from the stretch to its free end
          const w = Math.max(b.a, b.b);
          if (b.a > 0) el.append(line('una', b, x, b.join ? w : b.a));
          if (b.b > 0) el.append(line('unb', b, x, b.join ? w : b.b));
          x += w;
        }
        paint(el, k);
      };
      // a multivalent's cartoon: its chromosomes' synapsed stretches (two rails each, in their homologues' shades), joined by the axes that switch
      // partners (in their homologues' shades). Colours are changed on its chromosomes' own rows (▸).
      // (2026-12-17: one lane per chromosome, side by side, the switching axes crossing between lanes; end on end did not
      // show the geometry of a swap.) Drawn in SVG to the table's scale: x in µm, y in px (LANE px per chromosome).
      const LANE = 10, PAD = 2;
      const groupBarCell = (g, rs) => {
        const M = lanesOf.get(g[0]), HC = t.edges.some(axOf) ? homologsNow(t) : null, NS = 'http://www.w3.org/2000/svg';
        const W = Math.max(1e-6, M.width), Hh = PAD * 2 + g.length * LANE - 4;
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`); svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('width', pc(W)); svg.setAttribute('height', Hh); svg.classList.add('lanes');
        const el = (tag, a) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); svg.append(n); return n; };
        const col = (e, k, r) => (e != null ? homologColor(t, HC, e, k, r) : railColor(k, r, t));
        const top = (lane) => PAD + lane * LANE;
        // a lane's synapsed stretches: rail a over rail b (3 px each); its unpaired axes: 2 px lines on the outer edges
        for (const q of M.rails) el('rect', { x: q.x0, width: Math.max(0, q.x1 - q.x0), y: top(q.lane) + (q.r === 'a' ? 0 : 3), height: 3, fill: col(q.e, q.k, q.r) });
        for (const q of M.lines) el('rect', { x: q.x0, width: Math.max(0, q.x1 - q.x0), y: top(q.lane) + (q.r === 'a' ? 0 : 4), height: 2, fill: col(q.e, q.k, q.r) });
        // the switching axes: from the rail they leave to the rail they join
        for (const c of M.cross) el('line', { x1: c.x0, y1: top(c.l0) + (c.r0 === 'a' ? 1 : 5), x2: c.x1, y2: top(c.l1) + (c.r1 === 'a' ? 1 : 5), stroke: col(c.e, c.k, c.r0 === c.r1 ? c.r0 : c.r0), 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' });
        const box = h('span', { class: 'lbar lanes', style: { height: Hh + 'px' }, title: `Multivalent of chromosomes ${g.join(', ')}, one lane each (top to bottom: ${g.join(', ')}): synapsed ${fmtNum(rs.reduce((s, r) => s + r.length, 0))} µm in all; ` +
          rs.map((r) => `${r.id}: synapsed ${fmtNum(r.length)}, unpaired a ${fmtNum(r.unA || 0)}, b ${fmtNum(r.unB || 0)} µm`).join('; ') +
          `\nEach lane is one chromosome along its length: its synapsed stretches as two rails, a over b, in the shades of the homologues paired there, and its unpaired axes as thin lines. An axis that switches partners crosses to the rail it joins in the other lane, so a reciprocal swap shows as an X. Follow a shade to follow a homologue. ▸ shows each homologue end to end, with whom it pairs along it. Click a chromosome number on the left to make it the active one; click a homologue's bar to change its chromosome's colour.` }, svg);
        return h('td', { class: 'bar' }, box);
      };
      const barCell = (k, r) => {
        const custom = !!(t.colors && t.colors[k]), L = layouts.get(k) || [];
        const bubbles = L.filter((b) => b.join);
        const el = h('label', { class: 'lbar pick',
          title: `Chromosome ${k}: synapsed ${fmtNum(r.length)} µm` + (r.unA || r.unB ? `, unpaired a ${fmtNum(r.unA || 0)} µm, b ${fmtNum(r.unB || 0)} µm` : '') +
            (bubbles.length ? `\nUnpaired between synapsed stretches (drawn the length of the longer axis): ` + bubbles.map((b) => `a ${fmtNum(b.a)} / b ${fmtNum(b.b)} µm`).join('; ') : '') +
            `\nClick to change its colour (its lines, axes and its part of the Chromosomes layer; saved with the traces)` + (custom ? '. Right-click: back to its usual colour' : ''),
          onclick: (ev) => ev.stopPropagation(),
          oncontextmenu: (ev) => { ev.preventDefault(); ev.stopPropagation(); if (custom) app.traceSetColor(k, null); } });
        if (!L.length) el.append(h('i', { class: 'stub' })); // not traced yet: an outline in its colour
        drawBar(el, L, k);
        let from;
        el.append(h('input', { type: 'color', value: Colormaps.rgbToHex(...chromRGB(k, t)), 'aria-label': `Colour of chromosome ${k}`,
          onclick: (ev) => { ev.stopPropagation(); from = (t.colors && t.colors[k]) || null; },
          oninput: (ev) => { app.traceSetColor(k, ev.target.value, { live: true }); paint(el, k); },
          onchange: (ev) => app.traceSetColor(k, ev.target.value, { from }) }));
        return h('td', { class: 'bar' }, el);
      };
      const num = (v, cls) => h('td', cls ? { class: cls } : null, v ? fmtNum(v) : '');
      // status: ✓ when it is one path with two ends, ⚠ with what is wrong, ○ not traced yet
      const loopKs = new Set(loops.flatMap((x) => x.traces));
      const statusCell = (r) => loopKs.has(r.id) ? h('td', { class: 'status bad', title: 'One of its axes closes into a loop, with no ends (' + loops.filter((x) => x.traces.includes(r.id)).map((x) => x.name).join(', ') + '): check its joins' }, '⚠')
        : r.status === 'ok' ? h('td', { class: 'status ok', title: 'One path, two ends' }, '✓')
        : r.status === 'empty' ? h('td', { class: 'status muted', title: 'Not traced yet' }, '○')
          : h('td', { class: 'status bad', title: r.status + (r.nEnds !== 2 ? ' (' + r.nEnds + ' ends)' : '') }, '⚠');
      const twist = (k, has, what = 'its axes (homologues a and b)') => (has ? h('span', { class: 'twist' + (this.traceOpen.has(k) ? ' open' : ''), role: 'button', 'aria-expanded': String(this.traceOpen.has(k)),
        title: this.traceOpen.has(k) ? 'Fold ' + what + ' away' : 'Show ' + what,
        onclick: (ev) => { ev.stopPropagation(); if (this.traceOpen.has(k)) this.traceOpen.delete(k); else this.traceOpen.add(k); this.refreshTrace(); } }, '▸') : h('span', { class: 'twist none' }));
      const NCOL = 7; // eye, #, bar, Syn., Unsyn. a, Unsyn. b, status
      const hlKs = t.hl && !t.hl.axis ? t.hl.ks || new Set([t.hl.k]) : null, nHl = hlKs ? hlKs.size : 0;
      // a row click: highlights it and makes it the active chromosome (traceHighlight); a plain click while a new
      // trace is being drawn also gives that trace the row's number
      const rowClick = (k) => (ev) => {
        t.anchor = null;
        const how = ev.ctrlKey || ev.metaKey ? 'add' : ev.shiftKey ? 'range' : null;
        if (!how && app.traceDrawingNew()) app.traceDigit(k, false, true);
        app.traceHighlight(k, null, how);
      };
      // the ✎ is on every row, shown only on the active one, so the # column keeps its width when the active row
      // changes (it used to widen when "none" took it, and every bar shifted: 2026-12-16, reported)
      const actMark = (k) => (k === activeK ? h('span', { class: 'actmark', title: (app.traceDrawingNew() ? 'The trace being drawn is ' : 'New traces go to ') + (k ? 'chromosome ' + k : 'no chromosome (unassigned)') }, '✎') : h('span', { class: 'actmark off', 'aria-hidden': 'true' }, '✎'));
      const activeTip = (k) => (k === activeK ? `\n✎ Active: ${app.traceDrawingNew() ? 'the trace being drawn is' : 'new traces' + (t.clickMode === 'paint' ? ' and Paint' : '') + ' go to'} ${k ? 'this chromosome' : 'no chromosome'}` : `\nClick to make it the active one: new traces${t.clickMode === 'paint' ? ' and Paint' : ''} go to ${k ? 'it' : 'no chromosome'}`);
      // a chromosome's row (member: one of a multivalent's, shown indented when it is open, without its own ▸)
      const chromRow = (r, member = false) => {
        const hlOn = !!(hlKs && hlKs.has(r.id));
        const facts = r.nSeg ? `\n${r.nSeg} segment${r.nSeg === 1 ? '' : 's'}, ${r.nGap ? r.nGap + ' gap' + (r.nGap === 1 ? '' : 's') + ' (' + fmtNum(r.gapLen) + ' µm)' : 'no gaps'}, ${r.nEnds} ends; ${(r.rel * 100).toFixed(1)}% of the SC length. [ and ] step through its segments` : '\nNot traced yet';
        const tip = (hlOn
          ? `Highlighted: with ✎ Edit traces on, Delete deletes ${nHl > 1 ? 'the ' + nHl + ' highlighted rows' : 'chromosome ' + r.id}; click again (or Esc) to let go. Ctrl+click adds or removes rows, Shift+click selects a range`
          : `Click to highlight chromosome ${r.id} (with ✎ Edit traces on, Delete then deletes it). Ctrl+click adds it to the highlighted rows, Shift+click selects a range`) + activeTip(r.id) + facts +
          (member ? `\nPart of the multivalent ${multi.get(r.id).join(' + ')}: its own status here counts only its own segments` : '');
        const tr = h('tr', { 'data-label': r.id, class: [member ? 'memrow' : '', hlOn ? 'sel' : '', isShown(t, r.id) ? '' : 'hid', r.id === activeK ? 'act' : ''].filter(Boolean).join(' ') || null, title: tip },
          eye(r.id, 'chromosome ' + r.id),
          h('td', { class: 'id' }, member ? h('span', { class: 'twist none' }) : twist(r.id, r.nSeg > 0), String(r.id), actMark(r.id)),
          barCell(r.id, r),
          num(r.length), num(r.unA, 'un'), num(r.unB, 'un'),
          statusCell(r));
        tr.addEventListener('mousedown', (ev) => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey) ev.preventDefault(); }); // no text selection
        tr.addEventListener('click', rowClick(r.id));
        tbody.append(tr);
      };
      // a multivalent's row: "1 + 2", one eye for all of them, one cartoon, its lengths summed, its status as one trace
      const groupRow = (g, rs) => {
        const gk = g[0], shown = g.every((k) => isShown(t, k)), hlOn = !!(hlKs && g.every((k) => hlKs.has(k))), act = g.includes(activeK) ? activeK : null;
        const syn = rs.reduce((s, r) => s + r.length, 0), un = rs.reduce((s, r) => s + (r.unA || 0) + (r.unB || 0), 0);
        const st = groupStatus(t, new Set(g)), gl = loops.filter((x) => x.traces.some((k) => g.includes(k)));
        const eb = h('button', { type: 'button', class: 'eyebtn' + (shown ? '' : ' off'), 'aria-pressed': String(shown), 'aria-label': (shown ? 'Hide' : 'Show') + ' chromosomes ' + g.join(', '),
          title: (shown ? 'Shown: click to hide' : 'Hidden (all or some): click to show') + ` chromosomes ${g.join(', ')} in all views`,
          onclick: (ev) => { ev.stopPropagation(); for (const k of g) app.traceSetShown(k, !shown); } });
        eb.innerHTML = shown ? EYE_SVG : EYE_OFF_SVG;
        const status = gl.length ? h('td', { class: 'status bad', title: 'An axis closes into a loop, with no ends (' + gl.map((x) => x.name).join(', ') + '): check its joins' }, '⚠')
          : st === 'ok' ? h('td', { class: 'status ok', title: 'One multivalent: all its parts joined, every split with both axes' }, '✓')
            : h('td', { class: 'status bad', title: 'As one multivalent: ' + st }, '⚠');
        const tr = h('tr', { 'data-group': g.join(' '), class: ['grouprow', hlOn ? 'sel' : '', shown ? '' : 'hid', act != null ? 'act' : ''].filter(Boolean).join(' '),
          title: `Multivalent: chromosomes ${g.join(', ')}, joined where their homologues switch partners.\n` +
            (hlOn ? 'Highlighted: with ✎ Edit traces on, Delete deletes all of them; click again (or Esc) to let go' : 'Click to highlight them all (with ✎ Edit traces on, Delete then deletes them); Ctrl+click adds them to the highlighted rows') +
            (act != null ? `\n✎ Active: chromosome ${act}` : `\nClick to make chromosome ${gk} the active one`) + '\n▸ shows its homologues; click a number to highlight that chromosome and make it the active one' },
          h('td', { class: 'eye' }, eb),
          h('td', { class: 'id' }, twist(gk, true, 'its homologues'), h('span', { class: 'lanenums' }, ...g.map((k) => h('span', { class: 'lanenum' + (k === activeK ? ' act' : '') + (hlKs && hlKs.has(k) && !hlOn ? ' sel' : ''), role: 'button',
            title: `Chromosome ${k}: the ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][g.indexOf(k)] || 'next'} lane in the bar. Click to highlight it and make it the active one (new traces go to it); Ctrl+click adds it to the highlighted rows` + (k === activeK ? '\n✎ Active' : ''),
            onclick: (ev) => { ev.stopPropagation(); rowClick(k)(ev); } }, String(k)))), act != null ? h('span', { class: 'actmark', title: (app.traceDrawingNew() ? 'The trace being drawn is ' : 'New traces go to ') + 'chromosome ' + act }, '✎') : h('span', { class: 'actmark off', 'aria-hidden': 'true' }, '✎')),
          groupBarCell(g, rs),
          num(syn), h('td', { class: 'un', colspan: 2, title: 'Unpaired axes in all: ' + rs.map((r) => `${r.id}a ${fmtNum(r.unA || 0)}, ${r.id}b ${fmtNum(r.unB || 0)}`).join('; ') + ' µm' }, un ? fmtNum(un) : ''),
          status);
        tr.addEventListener('mousedown', (ev) => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey) ev.preventDefault(); });
        tr.addEventListener('click', (ev) => {
          t.anchor = null;
          const how = ev.ctrlKey || ev.metaKey ? 'add' : null, keep = g.includes(t.active) ? t.active : gk;
          if (!how && app.traceDrawingNew()) app.traceDigit(keep, false, true);
          app.traceHighlightGroup(g, how);
        });
        tbody.append(tr);
      };
      // A homologue's row under ▸ (2026-12-17, requested: in a multivalent the chromosome numbers say little; the
      // homologues are what is clear): its name, a bar of it end to end (its own shade on top; where synapsed, the
      // shade of what it pairs with there underneath; where unpaired, a thin line), its synapsed and unpaired
      // lengths, and ⚠ if it closes into a loop, pairs with itself, or is in pieces. The bar is the colour control
      // of the chromosome it is named after (its two homologues are that colour's two shades).
      const homologRow = (x, hiddenRow) => {
        const on = !!(t.hl && t.hl.axis === x.name), partners = x.partners || [], S = strips.get(x) || [], own = railColor(x.k, x.r, t);
        const HC = homologsNow(t), custom = !!(t.colors && t.colors[x.k]);
        const bar = h('label', { class: 'lbar pick', onclick: (ev) => ev.stopPropagation(),
          oncontextmenu: (ev) => { ev.preventDefault(); ev.stopPropagation(); if (custom) app.traceSetColor(x.k, null); },
          title: `Homologue ${x.name} end to end: its own shade on top; where it is synapsed, the shade of the homologue it pairs with there underneath; where unpaired, a thin line.` +
            (partners.length ? ` It pairs with ${partners.join(', ')}.` : '') + `\nClick to change the colour of chromosome ${x.k} (its two homologues are that colour's two shades)` + (custom ? '. Right-click: back to its usual colour' : '') });
        let pos = 0;
        S.forEach((blocks, j) => {
          if (j) pos += GAP;
          for (const b of blocks) {
            if (b.len <= 0) continue;
            if (b.syn) {
              bar.append(h('i', { class: 'syn sa', style: { left: pc(pos), width: pc(b.len), background: own } }));
              bar.append(h('i', { class: 'syn sb', style: { left: pc(pos), width: pc(b.len), background: b.e != null ? homologColor(t, HC, b.e, b.k, otherAx(b.r)) : own }, title: b.partner ? 'paired with ' + b.partner : '' }));
            } else bar.append(h('i', { class: 'una', style: { left: pc(pos), width: pc(b.len), background: own } }));
            pos += b.len;
          }
        });
        let from;
        bar.append(h('input', { type: 'color', value: Colormaps.rgbToHex(...chromRGB(x.k, t)), 'aria-label': `Colour of chromosome ${x.k}`,
          onclick: (ev) => { ev.stopPropagation(); from = (t.colors && t.colors[x.k]) || null; },
          oninput: (ev) => app.traceSetColor(x.k, ev.target.value, { live: true }),
          onchange: (ev) => app.traceSetColor(x.k, ev.target.value, { from }) }));
        const bad = x.loop ? 'It closes into a loop, with no ends: a linear chromosome cannot, so check its joins' : x.self ? 'It is paired with itself somewhere: check the rails at its joins' : S.length > 1 ? `It is in ${S.length} pieces: a gap along it is not joined` : null;
        const atr = h('tr', { class: 'axrow' + (on ? ' sel' : '') + (hiddenRow ? ' hid' : ''),
          title: `Homologue ${x.name}: ${fmtNum(x.syn)} µm synapsed, ${fmtNum(x.un)} µm unpaired, ${fmtNum(x.total)} µm in all` + (x.members.length > 1 ? `; it runs as ${x.members.join(', ')}` : '') + (partners.length ? '; paired with ' + partners.join(', ') : '') + (bad ? '. ⚠ ' + bad : '') +
            '\n' + (on ? 'Highlighted: with ✎ Edit traces on, Delete deletes its unpaired stretches; click again (or Esc) to let go' : 'Click to highlight homologue ' + x.name + ' (with ✎ Edit traces on, Delete then deletes its unpaired stretches)') },
          h('td', { class: 'eye' }),
          h('td', { class: 'axname' }, h('i', { class: 'axcol', style: { background: own } }), x.name),
          h('td', { class: 'bar' }, bar),
          num(x.syn), h('td', { class: 'un', colspan: 2 }, x.un ? fmtNum(x.un) : ''),
          bad ? h('td', { class: 'status bad', title: bad }, x.loop ? '⚠' : '⚠') : h('td', { class: 'status ok', title: 'One line, end to end' }, '✓'));
        atr.addEventListener('click', () => app.traceHighlight(x.k, x.name));
        tbody.append(atr);
      };
      for (const en of entries) {
        if (en.g) groupRow(en.g, en.rs); else chromRow(en.r);
        // open: the homologues of the multivalent or of the chromosome, indented under it
        if (!this.traceOpen.has(en.key)) continue;
        const hiddenRow = en.g ? en.g.every((k) => !isShown(t, k)) : !isShown(t, en.r.id);
        for (const x of homologsOpen.get(en.key) || []) homologRow(x, hiddenRow);
      }
      // the unassigned pieces ("none"): always there. A row like the others: a
      // click highlights them and makes "no chromosome" the active one (new traces are then unassigned); [ and ]
      // step through them, longest first
      const nUn = segmentOrder(t, 0).flat().length, showNone = true;
      if (showNone) {
        const hlOn = !!(hlKs && hlKs.has(0));
        const ur = h('tr', { class: ['unrow', hlOn ? 'sel' : '', isShown(t, 0) ? '' : 'hid', activeK === 0 ? 'act' : ''].filter(Boolean).join(' '),
          title: (nUn ? `Pieces not assigned to any chromosome (muted colours): ${nUn}, ${fmtNum(S.unassigned)} µm` : 'No unassigned pieces yet') +
            (hlOn ? '\nHighlighted: with ✎ Edit traces on, Delete deletes them; click again (or Esc) to let go' : '\nClick to highlight them (with ✎ Edit traces on, Delete then deletes them); [ and ] step through them') + activeTip(0) },
          eye(0, 'the unassigned pieces'),
          h('td', { class: 'id' }, h('span', { class: 'twist none' }), 'none', actMark(0)),
          h('td', { class: 'bar' }, nUn ? h('span', { class: 'lbar' }, h('i', { class: 'syn', style: { width: pc(S.unassigned), background: '#9aa0a6' } })) : null),
          num(S.unassigned), h('td', { class: 'un' }), h('td', { class: 'un' }), h('td', { class: 'status' }));
        ur.addEventListener('mousedown', (ev) => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey) ev.preventDefault(); });
        ur.addEventListener('click', rowClick(0));
        tbody.append(ur);
      }
      this.traceRowOrder = rows.map((r) => r.id).concat(showNone ? [0] : []); // Shift+click selects a range in this order
      // + New chromosome: the lowest free number becomes the active one, ready to trace
      const nextK = app.traceFreeNumber();
      const addRow = h('tr', { class: 'addrow', title: `Add chromosome ${nextK} and make it the active one: new traces${t.clickMode === 'paint' ? ' and Paint' : ''} go to it` + (app.traceDrawingNew() ? ', and so does the trace being drawn' : '') },
        h('td', { class: 'add', colspan: NCOL }, '＋ New chromosome', h('span', { class: 'muted' }, ' ' + nextK)));
      addRow.addEventListener('click', () => app.traceNewChromosome());
      tbody.append(addRow);
      const allOpen = entries.filter((en) => en.g || en.r.nSeg).every((en) => this.traceOpen.has(en.key));
      // the eye in the heading shows or hides all the trace lines at once (key T), as the "Show traces" tick did
      const allEye = h('button', { type: 'button', class: 'eyebtn' + (t.visible ? '' : ' off'), 'aria-pressed': String(t.visible), 'aria-label': (t.visible ? 'Hide' : 'Show') + ' all traces',
        title: (t.visible ? 'All traces shown: click to hide them all' : 'All traces hidden: click to show them') + ' (key T), e.g. to look at the image underneath. The eyes below hide single chromosomes, or the unassigned pieces.',
        onclick: (ev) => { ev.stopPropagation(); app.traceToggleVisible(); } });
      allEye.innerHTML = t.visible ? EYE_SVG : EYE_OFF_SVG;
      const heads = [
        h('th', { class: 'eye' }, allEye),
        h('th', { class: 'id', title: allOpen ? 'Fold every chromosome\'s axes away' : 'Show every chromosome\'s axes', onclick: () => { if (allOpen) this.traceOpen.clear(); else for (const en of entries) if (en.g || en.r.nSeg) this.traceOpen.add(en.key); this.refreshTrace(); } }, h('span', { class: 'twist' + (allOpen ? ' open' : '') }, '▸'), '#'),
        h('th', { class: 'bar', title: 'Length to one scale: a synapsed stretch as its two rails, a over b, each in the shade of the homologue on it; unpaired axes a (top edge) and b (bottom edge) as thin lines going on from them. Follow a shade to follow a homologue, also across partner switches. Click a bar to change that chromosome\'s colour' }),
        h('th', { title: 'Length of the synapsed part (the SC), gap links included, µm' }, 'Syn. µm'),
        h('th', { class: 'un', title: 'Length of unpaired axis a (where the trace splits), µm' }, 'Unsyn. a'),
        h('th', { class: 'un', title: 'Length of unpaired axis b, µm' }, 'Unsyn. b'),
        h('th', { class: 'status', title: '✓ one path with two ends · ⚠ needs checking (hover for why) · ○ not traced yet' })];
      host.append(h('div', { class: 'tablewrap' }, h('table', { class: 'data trace-table' + (t.visible ? '' : ' all-hidden') }, h('thead', null, h('tr', null, heads)), tbody)));
      this.segInfo = h('p', { class: 'muted small seginfo' });
      host.append(this.segInfo);
      const nHid = t.hidden ? t.hidden.size : 0, solo = t.active > 0 ? t.active : 0;
      host.append(
        check('Draw chromosomes as ladders', app.traceLadders !== false, (v) => { app.traceLadders = v; app.requestRender(); }, 'A chromosome\'s synapsed stretches are drawn as two rails with rungs (its two axes, the SC); where a trace splits, the unpaired axes are drawn as single thin lines. Untick for plain lines.'),
        h('div', { class: 'btns' },
          h('button', { disabled: (!nHid && t.visible) || null, title: 'Show every chromosome and the unassigned pieces', onclick: () => app.traceShowOnly(null) }, 'Show all'),
          h('button', { disabled: !solo || null, title: 'Hide everything except the active chromosome (pick it with its number key or by clicking its row)', onclick: () => app.traceShowOnly(solo) }, 'Show only ' + (solo ? 'chromosome ' + solo : 'the active chromosome')),
          h('button', { disabled: !nUn || null, title: 'Hide or show the pieces not assigned to any chromosome', onclick: () => app.traceSetShown(0, !isShown(t, 0)) }, isShown(t, 0) ? 'Hide unassigned' : 'Show unassigned')));
      if (nHid && t.visible) {
        const hk = [...t.hidden].filter((k) => k > 0).sort((a, b) => a - b), parts = [];
        if (hk.length) parts.push((hk.length > 1 ? 'chromosomes ' + hk.slice(0, -1).join(', ') + ' and ' : 'chromosome ') + hk[hk.length - 1]);
        if (t.hidden.has(0)) parts.push('the unassigned pieces');
        host.append(h('p', { class: 'muted small' }, 'Hidden: ' + parts.join(', and ') + '. Hidden parts cannot be clicked or changed by strokes; editing a chromosome shows it again.'));
      }
      // editing: ✎ and the click actions are the toolbar at the top (traceToolBar); below the table, the chosen
      // tool's options
      const pieces = tracePieces(t);
      // Which chromosome clicks go to. The table's rows set it (a click makes a row the active one; + New chromosome
      // adds one), as do keys 1–9 and 0, so the panel only says which it is. Select mode: an Assign to menu for the
      // selected segment, and Delete.
      const who = (k) => (k > 0 ? 'chromosome ' + k : 'no chromosome (unassigned)');
      const chip = (k) => h('i', { class: 'act-chip', style: { background: k > 0 ? chromColor(k, t) : '#9aa0a6' } });
      let keyLabel, keys;
      if (t.clickMode === 'select') {
        const nk = app.traceFreeNumber(), ids = rows.filter((r) => r.nSeg).map((r) => r.id);
        const menu = h('select', { 'aria-label': 'Assign the selected segment to', title: 'Assign the selected segment to a chromosome (keys 1–9; 0 unassigns; Shift, or the tick below: as a shared segment)',
          onchange: (ev) => { const v = ev.target.value; ev.target.value = ''; ev.target.blur(); if (v !== '') app.traceDigit(v === 'new' ? nk : +v, false, true); } },
        h('option', { value: '' }, 'Assign to…'),
        ...ids.map((k) => h('option', { value: k }, 'chromosome ' + k + (k <= 9 ? '  · key ' + k : ''))),
        h('option', { value: 0 }, 'none: unassign  · key 0'),
        h('option', { value: 'new' }, 'new chromosome ' + nk));
        keyLabel = 'Selected segment';
        keys = h('div', { class: 'btns assign-row' }, menu,
          h('button', { class: 'danger', title: 'Delete the selected segment or link from the trace (key Delete). Ctrl+Z restores it.', onclick: () => { if (!app.traceDeleteLit()) app.traceDigit(DEL); } }, 'Delete'));
      } else {
        const drawing = app.traceDrawingNew();
        keyLabel = t.clickMode === 'trace' ? (drawing ? 'This trace is' : 'New traces go to') : t.clickMode === 'paint' ? 'Paint gives segments to' : 'Active chromosome';
        const k = drawing ? t.tip.k : t.active;
        keys = h('p', { class: 'active-line', title: 'Click a row in the table to change it, ＋ New chromosome for a new one, or press 1–9 (0: no chromosome)' },
          chip(k), h('b', null, t.clickMode === 'paint' && !k ? 'none: Paint takes segments off their chromosome' : who(k)),
          h('span', { class: 'muted small' }, '  · click a row, or ＋ New chromosome'));
      }
      const shared = t.clickMode === 'paint' || t.clickMode === 'route' || t.clickMode === 'select' ? check('Add as shared segment', t.shared, (v) => { t.shared = v; }, 'Where two chromosomes lie together: the segment goes to both. Same as Shift+click / Shift+digit.') : null;
      this.traceSelInfo = h('p', { class: 'muted small' });
      // the channel Trace and Guide follow (the ZYP1 channel): shown, and changeable, so a wrong default is visible
      let traceOn = null;
      if (t.clickMode === 'trace' || t.clickMode === 'guide') {
        const N = app.dims ? app.dims[0] * app.dims[1] * app.dims[2] : 0, cur = app.traceImage();
        const chans = app.layers.filter((L) => L.kind === 'intensity' && L.data && L.data.length === N);
        if (chans.length > 1 || !cur) {
          const sel = h('select', { title: 'The channel the path between clicks follows: pick the SC channel (ZYP1). It defaults to the ZYP1 channel (the channel traced automatically, if that was run).',
            onchange: (ev) => { t.traceOn = chans[+ev.target.value] || null; app._pathCache = null; this.refreshTrace(); } },
          chans.map((L, i) => h('option', { value: i, selected: L === cur || null }, layerOptName(app, L))));
          traceOn = h('div', { class: 'row2' }, h('label', null, 'Trace on'), sel);
        }
      }
      // the channel unpaired axes follow after a split (F): the axis marker, e.g. ASY1; remembered by channel name
      let axesOn = null;
      if (t.clickMode === 'trace') {
        const N = app.dims ? app.dims[0] * app.dims[1] * app.dims[2] : 0, cur = app.traceAxisImage();
        const chans = app.layers.filter((L) => L.kind === 'intensity' && L.data && L.data.length === N);
        const sel = h('select', { title: 'The channel unpaired axes follow once a trace splits (F): pick the axis channel (ASY1, say). "Same as Trace on" follows the SC channel. The choice is remembered by channel name for the next file.',
          onchange: (ev) => {
            const L = ev.target.value === '' ? null : chans[+ev.target.value] || null;
            t.axisOn = L;
            try { if (L) localStorage.setItem('synaptoSnap.axisChannel', L.name); else localStorage.removeItem('synaptoSnap.axisChannel'); } catch (e) { /* storage off */ }
            ev.target.blur(); this.refreshTrace(); app.requestRender();
          } },
        h('option', { value: '', selected: !cur || null }, 'Same as Trace on'),
        chans.map((L, i) => h('option', { value: i, selected: L === cur || null }, layerOptName(app, L))));
        axesOn = h('div', { class: 'row2' }, h('label', null, 'Axes on'), sel);
      }
      // Trace: suggested ways on from the end of the trace being drawn (number keys take them)
      let suggestRow = null;
      if (t.clickMode === 'trace') {
        const lens = [0, 3, 5, 8, 12], cur = app.traceSuggestLen || 0;
        const sel = h('select', { title: 'While you trace, the way on is suggested as a dashed line wherever your trace runs along a chain of an automatic trace of the image (inside the clipping box, if one is set) (made in the background if you have not run Trace chromosomes). Press 1 to take it; Shift+scroll moves where it stops; or click on it where you want to stop. A suggestion stops where the automatic tracer was unsure; this sets the most it takes by default.',
          onchange: (ev) => { app.traceSuggestLen = +ev.target.value; ev.target.blur(); if (t.sugg) t.sugg = null; app.traceSuggestSoon(); app.requestRender(); this.refreshTraceSelection(); } },
        lens.map((v) => h('option', { value: v, selected: v === cur || (!lens.includes(cur) && v === 5) || null }, v ? 'up to ' + fmtNum(v) + ' µm' : 'Off')));
        suggestRow = h('div', { class: 'row2' }, h('label', null, 'Suggestions'), sel);
      }
      // Erase: the eraser's size (radius in screen px; Shift+scroll over a view changes it too)
      let eraseRow = null;
      this.eraseSlider = null;
      if (t.clickMode === 'erase') {
        this.eraseSlider = sliderRow({ label: 'Eraser radius', min: 2, max: 80, step: 1, value: app.traceEraseR(), hint: 'How far from the mouse the eraser reaches, in screen pixels (the dashed circle). Shift+scroll over a view changes it too. Zoom in to erase finely.', onInput: (v) => app.traceSetEraseR(v) });
        eraseRow = this.eraseSlider.el;
      }
      // finishing the trace in progress, so that the next click (or number) starts a new one
      this.traceDoneBtn = h('button', { class: 'wide', style: { display: 'none' }, title: 'Finish the trace in progress (Esc, Enter, a double-click or a right-click do the same). Then the number keys pick a chromosome again and the next click starts a new trace.', onclick: () => app.traceFinish() }, '✓ Done with this trace');
      // splitting the trace in progress into its two axes, and switching between them (filled in by refreshTraceSelection)
      this.traceSplitRow = h('div', { class: 'btns', style: { display: 'none' } });
      // Select mode: what the selected segment is (synapsed, axis a / b) and which rail an axis joined
      this.traceAxisRow = h('div', { class: 'btns', style: { display: 'none' } });
      // (The "Assemble & correct" heading went on 2026-12-16: its explanation is in the section's ⓘ, and ✎ and the click
      // actions are the toolbar at the top.)
      host.append(...(traceOn ? [traceOn] : []), ...(axesOn ? [axesOn] : []), ...(suggestRow ? [suggestRow] : []), ...(eraseRow ? [eraseRow] : []),
        h('label', { class: 'sub' }, keyLabel), keys, this.traceSelInfo, this.traceSplitRow, this.traceAxisRow, this.traceDoneBtn, ...(shared ? [shared] : []),
        // Gap on/off and Unassign all only with pieces (tracePieces); Clear chromosome was dropped on 2026-12-16 (deleting
        // the chromosome's row does it, renumbering included)
        h('div', { class: 'btns' },
          pieces || t.bridges.length ? h('button', { onclick: () => app.traceToggleBridge(), title: 'Turn the selected gap bridge on or off (key B)' }, 'Gap on/off') : null,
          h('button', { onclick: () => app.traceUndo(), title: 'Ctrl+Z' }, 'Undo'),
          h('button', { onclick: () => app.traceRenumber(), title: 'Number chromosomes 1…N from longest to shortest, each keeping its colour' }, 'Renumber by length'),
          pieces ? h('button', { title: 'Take every segment off its chromosome (they stay in the trace, muted, as pieces to give out again)', onclick: () => { if (confirm('Unassign all segments from all chromosomes?')) app.traceClear(null); } }, 'Unassign all') : null),
        sliderRow({ label: 'Solid within ± µm', min: 0.05, max: 1.5, log: true, step: 0.01, value: traceDepth(app), hint: 'On slice views (Slice without max projection, and Ortho), trace parts within this distance of the plane are drawn solid; parts further away fade out.', onInput: (v) => { app.traceDepth = v; app.requestRender('2d'); } }).el,
        // saving and the CSV tables are in the I/O tab (refreshTraceIO)
        ...(t.mode === 'imported' || t.mode === 'manual' ? [] : [h('p', { class: 'muted small', title: t.deconv && t.deconv.sigma ? `Sharpened along Z first: axial σ ${fmtNum(t.deconv.sigma)} µm, ${t.deconv.how}` : t.deconv && t.deconv.skipped ? 'Z sharpening skipped: ' + t.deconv.skipped : '' },
          `Automatic trace settings: max bend ${Math.round(t.params.maxBend * 180 / Math.PI)}°, max gap ${fmtNum(t.params.maxGap)} µm, pieces under ${fmtNum(t.params.minLen)} µm ignored` +
            (t.deconv && t.deconv.sigma ? '; sharpened along Z first.' : t.deconv && t.deconv.skipped ? '; Z sharpening skipped.' : '; no Z sharpening.'))]));
      this.refreshTraceSelection();
      this.refreshTraceFile();
    },
    /**
     * The trace's part of the I/O tab (2026-12-16; it was under the tracing panel): open .traces files (one, or several for several nuclei), the file the
     * trace saves to, Save, Save as…. The CSV tables are in the I/O tab's Tables (ui.refreshIOTables).
     */
    refreshTraceIO() {
      const app = this.app, t = app.trace, host = this.traceIOHost;
      if (this.refreshIOTables) this.refreshIOTables();
      if (!host) return;
      host.innerHTML = '';
      this.traceFileInfo = this.traceSaveBtn = null;
      if (!app.dims) { host.append(h('p', { class: 'muted small' }, 'Open an image first.')); return; }
      const nuc = app.nucActive ? app.nucActive() : null;
      // one button for one file or several (2026-12-17; "Open trace files…" under Regions did the same for several)
      const open = h('button', {
        title: 'Open paths traced in Fiji SNT (or saved from here) on this image, e.g. a ground truth: one file, or several at once for several nuclei. ' +
          'With no regions, one file becomes the image\'s trace. Several files, or any once there are regions, go each to the nucleus whose region holds it, whichever is selected (a region is made around it where there is none; a nucleus with another trace asks first). ' +
          'Paths named "Chr 1", "Chr 2"… become those chromosomes. In Chrome and Edge, Save then writes your changes back to the file.',
        onclick: () => SNTTraces.pickTraces(app),
      }, 'Open .traces…');
      host.append(h('label', { class: 'sub' }, 'Trace' + (nuc ? ' · ' + nuc.name : '')));
      if (!t) { host.append(h('div', { class: 'btns' }, open)); return; }
      this.traceFileInfo = h('div', { class: 'small trace-file' });
      host.append(this.traceFileInfo,
        h('div', { class: 'btns' },
          this.traceSaveBtn = h('button', { onclick: () => app.saveTraces() }, 'Save'),
          h('button', { onclick: () => app.saveTracesAs({ unassigned: !!this.sntUnassigned }), title: 'Save the traces as a new SNT (Fiji) .traces file: choose its name and folder. One path per chromosome, named "Chromosome N". Save then keeps writing to that file. (Ctrl+Shift+S)' }, 'Save as…'),
          open),
        h('div', { class: 'btns' },
          h('button', { onclick: () => app.saveHomologsAs(),
            title: 'For measuring along each homologue, e.g. where HEI10 foci lie on it and how far apart they are: a second .traces file with one path per homologue ("Homologue 3a"), end to end through its synapsed stretches and unpaired axis alike, so it does not break where the chromosome splits. After a partner switch it goes on along the other chromosome ("Homologue 3a + 5b"). Each synapsed stretch is in it twice, once per homologue, on the same points.\n\nThe traces themselves are saved as before (Save); SynaptoSnap does not open this file as traces. The Homologue paths table (Tables, below) has the same lines with the distance along each and whether each point is synapsed.' },
          'Save homologues…')),
        check('Save as… includes unassigned pieces', !!this.sntUnassigned, (v) => { this.sntUnassigned = v; }, 'Also save the pieces not assigned to a chromosome, as paths named "Unassigned piece N". Save to the file the trace came from always includes them, so nothing is dropped from it.'));
      this.refreshTraceFile();
    },
    /** Segment ids of the chromosome that [ and ] step along (the row last clicked, or the shown segment's), in order. */
    segListOrder() {
      const t = this.app.trace;
      return t && this.segChrom != null ? segmentOrder(t, this.segChrom).flat() : [];
    },
    /**
     * The line under the table for the segment shown ([ / ], a click on the unassigned row, Select mode): which one
     * of its chromosome's it is. The stepping list follows a newly selected segment to its chromosome, otherwise
     * stays on the row you used.
     */
    syncSegMenus() {
      const app = this.app, t = app.trace;
      if (!t) return;
      const selId = t.sel && t.sel.type === 'edge' && t.edges[t.sel.id] ? t.sel.id : -1;
      const k1 = selId >= 0 ? t.edgeChrom[selId] : 0, k2 = selId >= 0 ? t.edgeChrom2[selId] : 0;
      const inList = (k) => (k ? k1 === k || k2 === k : !k1 && !k2);
      if (selId !== this.segSelSeen) {
        this.segSelSeen = selId;
        if (selId >= 0 && !inList(this.segChrom)) this.segChrom = k1 || k2 || 0;
      }
      const k = inList(this.segChrom) ? this.segChrom : k1 || k2 || 0;
      const list = selId >= 0 ? segmentOrder(t, k).flat() : [], pos = list.indexOf(selId);
      if (pos >= 0 && k === this.segChrom) { this.segLastList = list; this.segLastChrom = k; }
      if (this.segInfo) {
        if (pos >= 0) {
          const e = t.edges[selId];
          let z0 = Infinity, z1 = -Infinity;
          for (const q of e.pts) { if (q[2] < z0) z0 = q[2]; if (q[2] > z1) z1 = q[2]; }
          this.segInfo.textContent = `Showing segment ${pos + 1} of ${list.length} ${k ? 'along chromosome ' + k : 'unassigned (longest first)'}: #${selId + 1}, ${fmtNum(e.length)} µm, z ${z0.toFixed(1)}–${z1.toFixed(1)} µm. [ and ] step to the previous / next one; Esc clears the highlight.`;
          this.segInfo.style.display = '';
        } else { this.segInfo.textContent = ''; this.segInfo.style.display = 'none'; }
      }
    },
    refreshTraceSelection() {
      const app = this.app, t = app.trace;
      if (!t || !this.traceSelInfo) return;
      this.syncSegMenus();
      const s = t.sel;
      if (this.traceDoneBtn) this.traceDoneBtn.style.display = app.tool === 'trace' && t.clickMode === 'trace' && t.tip ? '' : 'none';
      // Trace: split the trace in progress into its axes (F), pair them up again, switch axis (Tab)
      const row = this.traceSplitRow, at = app.traceTipAt();
      if (row) {
        row.innerHTML = '';
        row.style.display = at && at.k > 0 ? '' : 'none';
        if (at && at.k > 0) {
          row.append(h('button', { title: at.x ? 'Pair this axis up again with its partner: the trace goes on synapsed from where the two meet (key F; or click its partner\'s end). If its partner is not traced yet, or ended where this axis has no place, it synapses again here, as Shift+F.' : 'The two axes part here (asynapsis, a partner switch): from here clicks trace axis a, then Tab for axis b (key F)', onclick: () => app.traceSplit() }, at.x ? '⇉ Pair up again (F)' : '⑂ Split into axes (F)'));
          if (at.x) row.append(h('button', { title: 'This axis synapses again here, with a new partner (an inversion loop; a partner switch within the chromosome): clicks trace the chromosome synapsed from here, and its other rail here is left for another axis to join (key Shift+F)', onclick: () => app.traceSplit(true) }, '⤳ Synapse here (Shift+F)'));
          if (at.x) row.append(h('button', { title: 'Go on with the other axis (key Tab)', onclick: () => app.traceSwitchAxis() }, '⇄ Axis ' + otherAx(at.x) + ' (Tab)'));
        }
      }
      // Select: mark the selected segment synapsed or as an axis; swap the rail an axis joined
      const ar = this.traceAxisRow, se = s && s.type === 'edge' && app.tool === 'trace' && t.clickMode === 'select' ? t.edges[s.id] : null;
      if (ar) {
        ar.innerHTML = '';
        ar.style.display = se && kOf(t, s.id) > 0 ? '' : 'none';
        if (se && kOf(t, s.id) > 0) {
          const x = axOf(se), mk = (v, l, tip) => h('button', { class: x === v ? 'on' : null, title: tip, onclick: () => { app.traceSetAxis(s.id, v); } }, l);
          ar.append(mk(null, 'Synapsed', 'This segment is synapsed (both axes, the SC)'), mk('a', 'Axis a', 'This segment is unpaired axis a of its chromosome'), mk('b', 'Axis b', 'This segment is unpaired axis b of its chromosome'));
          // the join at the end of this axis, if it ends on another trace's synapsed end
          const k = kOf(t, s.id), j = x ? [s.id, ...walkAxis(t, k, se.a, x).edges, ...walkAxis(t, k, se.b, x).edges].find((i) => t.edges[i].to) : undefined;
          if (j != null) ar.append(h('button', { title: 'This axis ends on another trace and goes on as one of its rails (for following each homologue): swap to the other rail', onclick: () => app.traceSwapRail(j) }, 'Swap rails (now ' + t.edges[j].to.r + ')'));
        }
      }
      if (app.tool !== 'trace') { this.traceSelInfo.textContent = ''; return; }
      if (t.clickMode === 'trace') {
        const tp = t.tip, name = (k) => (k ? 'chromosome ' + k : 'unassigned');
        // Idle, nothing is said here: how to trace is in the Trace tool's hover text and the section's ⓘ (2026-12-16)
        if (!tp) this.traceSelInfo.textContent = '';
        else if (tp.kind === 'point') this.traceSelInfo.textContent = 'Start point set. Click the next point along the chromosome (Shift+click: straight there), or a trace to join it (Esc cancels).';
        else if (tp.kind === 'trace') this.traceSelInfo.textContent = `Trace selected (${name(tp.k)}, ends marked white). Click a point to extend it from its nearest end (Shift+click: straight there), or near another trace's end to join it on at the closest ends; it stays selected, so you can keep going. Esc, Enter or a right-click lets go.`;
        else if (tp.ax) {
          const ai = app.traceAxisImage();
          this.traceSelInfo.textContent = `Tracing unpaired axis ${tp.ax} of ${name(tp.k)}, on ${ai ? ai.name : (app.traceImage() || { name: '?' }).name + ' (pick the axis channel, e.g. ASY1, under Axes on)'}: click the next point (Shift+click: straight there). Tab: axis ${otherAx(tp.ax)}. F, or a click on its partner's end (white dot): the two pair up again there. A click near another trace's end: this axis joins it there (a partner switch). Esc or a double-click finishes (the axis stays unpaired to its end).`;
        } else {
          const len = tp.own.reduce((s2, i) => s2 + (t.edges[i] ? t.edges[i].length : 0), 0);
          this.traceSelInfo.textContent = `Tracing (${name(tp.k)}, ${fmtNum(len)} µm so far): click the next point (Shift+click: straight there, where the stretch cannot find its way), or another trace to join it. ${tp.k > 0 ? 'F splits it into its two axes here (asynapsis, a partner switch). ' : ''}Esc, Enter, a double-click, a right-click or a click on the last point finishes; Ctrl+Z takes back the last stretch.`;
        }
        if (tp) this.traceSelInfo.textContent += ' ' + app.traceSuggestInfo();
        return;
      }
      // the idle instructions for each tool are in its hover text; only what is going on is said here
      if (t.clickMode === 'erase') { this.traceSelInfo.textContent = ''; return; }
      if (t.active === DEL && t.clickMode !== 'select' && !s) {
        this.traceSelInfo.textContent = t.clickMode === 'paint' ? 'Delete: click a track to remove the whole piece from the trace (Alt+click = one segment), or click a gap/link to remove it. Ctrl+Z restores.'
          : t.clickMode === 'route' ? (t.anchor != null ? 'Delete: now click the other end of the stretch to remove.' : 'Delete: click the start, then the end of a stretch to remove it from the trace.')
          : 'Delete: drag over segments to remove them from the trace (assigned or not). Shift+drag (or middle/right drag) pans.';
        return;
      }
      if (t.clickMode === 'route' && t.anchor != null) { this.traceSelInfo.textContent = `Routing for chromosome ${t.active}: click the next point along it (Esc ends the route).`; return; }
      if (!s) { this.traceSelInfo.textContent = ''; return; }
      if (s.type === 'edge') {
        const e = t.edges[s.id], k = t.edgeChrom[s.id], k2 = t.edgeChrom2[s.id];
        this.traceSelInfo.textContent = `Segment ${s.id + 1}: ${fmtNum(e.length)} µm → ${k ? 'chromosome ' + k : 'unassigned'}${k2 ? ' + shared with ' + k2 : ''}${axOf(e) ? ', unpaired axis ' + e.ax : ''}.` + (t.clickMode === 'select' ? ' Press 1–9 to reassign, 0 to unassign, Delete to remove it from the trace.' : ' To change it with the number keys, switch to Select.');
      } else {
        const b = t.bridges[s.id];
        this.traceSelInfo.textContent = `${b.user ? 'Hand-drawn link' : 'Gap bridge'}: ${fmtNum(b.length)} µm, ${b.on === false ? 'OFF' : 'on'}${b.forced ? ' (long/sharp)' : b.linked ? ' (longer gap, linked along a faint ridge)' : b.bright ? ' (linked: the image stays bright across the gap)' : ''}. Press B to toggle${t.clickMode === 'select' ? ', Delete to remove it' : ''}.`;
      }
    },
    toggleTraceEdit() {
      const app = this.app;
      app.tool = app.tool === 'trace' ? null : 'trace';
      app.traceEditOff();
      // Switching editing on or off leaves the view as it is: the view (3D, Slice, Ortho), Max projection, zoom and pan
      // (2026-12-17, requested). Until then, editing from 3D switched to Slice with Max projection on, and leaving
      // switched the projection off again. In 3D a click selects and joins traces; points are placed in Slice or Ortho.
      this.syncTool();
      this.refreshTrace();
      app.requestRender();
    },
    /** Save as… for a CSV table (the browser's save dialog where there is one; else a name, then a download). */
    async saveCSV(text, name) {
      try {
        const res = await saveFileAs(() => new Blob([text], { type: 'text/csv' }), name, { description: 'CSV table', mime: 'text/csv', ext: ['.csv'] });
        if (res) this.app.status('Saved ' + res.name + (res.handle ? '' : ' (in your downloads)'));
      } catch (e) { this.app.error('Could not save ' + name + ': ' + e.message); }
    },
    /** The line under "Save traces": which file the trace is saved to, and whether there are unsaved changes. */
    refreshTraceFile() {
      const el = this.traceFileInfo, t = this.app.trace;
      if (!el || !t) return;
      const f = t.file, unsaved = this.app.traceUnsaved(), dot = unsaved ? '● unsaved changes' : 'no unsaved changes';
      el.innerHTML = '';
      el.classList.toggle('unsaved', unsaved);
      if (f && f.handle) el.append('File: ', h('b', null, f.name), ' · ' + dot);
      else if (f && f.downloaded) el.append('Last saved as ', h('b', null, f.name), ' (downloaded) · ' + dot);
      else if (f) el.append('Opened from ', h('b', null, f.name), ` · ${dot}. This browser cannot write to that file: Save makes a new one.`);
      else el.append(unsaved ? '● Not saved to a file yet' : 'Not saved to a file yet');
      if (this.traceSaveBtn) {
        this.traceSaveBtn.textContent = f && f.handle ? 'Save' : 'Save…';
        this.traceSaveBtn.title = f && f.handle
          ? `Write the traces back to ${f.name}, unassigned pieces included${f.fromImport && !f.confirmed ? ' (asks first)' : ''} (Ctrl+S)`
          : 'Save the traces to a new file (the trace was not opened from a file this browser can write to) (Ctrl+S)';
      }
    },
    exportTraceLengths() {
      const app = this.app, t = app.trace;
      if (!t) return;
      const rows = app.traceSummary().rows.filter((r) => r.nSeg);
      // length_um is the synapsed part (the SC); where a trace splits, its unpaired axes are in their own columns
      const cols = [['id', 'chromosome'], ['length', 'length_um'], ['unA', 'unsynapsed_axis_a_um'], ['unB', 'unsynapsed_axis_b_um'], [(r) => r.rel * 100, 'percent_of_total'], ['nSeg', 'segments'], ['nGap', 'gaps_bridged'], ['gapLen', 'gap_length_um'], ['nEnds', 'ends'], ['status', 'status'], ['meanI', 'mean_intensity'],
        [(r) => (r.ends[0] != null && t.nodes[r.ends[0]] ? t.nodes[r.ends[0]].map((v) => v.toFixed(3)).join(' ') : ''), 'end1_xyz_um'], [(r) => (r.ends[1] != null && t.nodes[r.ends[1]] ? t.nodes[r.ends[1]].map((v) => v.toFixed(3)).join(' ') : ''), 'end2_xyz_um']];
      this.saveCSV(toCSV(rows, cols), (app.vol ? app.vol.name : 'volume') + '_chromosome_lengths.csv');
    },
    /** Each axis (homologue) followed through splits and joins: synapsed, unsynapsed and total length, and its partners. */
    exportAxisLengths() {
      const app = this.app, t = app.trace;
      if (!t) return;
      const rows = homologs(t);
      if (!rows.length) return app.toast('No chromosomes assigned yet');
      const cols = [['name', 'axis'], [(r) => r.traces.join(' '), 'traces'], ['syn', 'synapsed_um'], ['un', 'unsynapsed_um'], ['total', 'total_um'], [(r) => r.partners.join(' '), 'paired_with']];
      this.saveCSV(toCSV(rows, cols), (app.vol ? app.vol.name : 'volume') + '_axis_lengths.csv');
    },
    /**
     * Homologue paths (2026-12-17): every point of each homologue end to end (homologPaths), with the distance along
     * it from its first point, so a focus found next to a point is at that distance along its homologue, and two foci
     * on one homologue are the difference apart, across synapsed stretches and unpaired axes alike.
     */
    exportHomologPaths() {
      const app = this.app, t = app.trace;
      if (!t) return;
      const H = homologPaths(t), rows = [];
      if (!H.length) return app.toast('No chromosomes assigned yet');
      for (const x of H) {
        const also = x.members.filter((m) => m !== String(x.k) + x.r).join(' ');
        x.parts.forEach((q, j) => {
          let s = 0;
          q.pts.forEach((p, m) => {
            if (m) s += Math.hypot(p[0] - q.pts[m - 1][0], p[1] - q.pts[m - 1][1], p[2] - q.pts[m - 1][2]);
            rows.push({ h: x.name, also, part: j + 1, m, s, x: p[0], y: p[1], z: p[2], syn: q.syn[m] ? 1 : 0, on: q.on[m] || '' });
          });
        });
      }
      this.saveCSV(toCSV(rows, [['h', 'homologue'], ['also', 'continues_as'], ['part', 'part'], ['m', 'point'], ['s', 'distance_um'], ['x', 'x_um'], ['y', 'y_um'], ['z', 'z_um'], ['syn', 'synapsed'], ['on', 'on_chromosome']]),
        (app.vol ? app.vol.name : 'volume') + '_homologue_paths.csv');
    },
    exportTraceCoords() {
      const app = this.app, t = app.trace;
      if (!t) return;
      const rows = [];
      t.edges.forEach((e, i) => e.pts.forEach((p, j) => rows.push({ k: t.edgeChrom[i], k2: t.edgeChrom2[i], ax: axOf(e) || '', seg: i + 1, j, x: p[0], y: p[1], z: p[2] })));
      this.saveCSV(toCSV(rows, [['k', 'chromosome'], ['k2', 'shared_with'], ['ax', 'unpaired_axis'], ['seg', 'segment'], ['j', 'point'], ['x', 'x_um'], ['y', 'y_um'], ['z', 'z_um']]), (app.vol ? app.vol.name : 'volume') + '_traces.csv');
    },
  });
})();

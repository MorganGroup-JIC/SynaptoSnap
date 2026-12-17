/* SynaptoSnap — import and export of SNT (Fiji "Simple Neurite Tracer") .traces files.
 *
 * A .traces file is XML, normally gzip-compressed: <tracings> holds <samplespacing> (voxel size and
 * unit), <imagesize> and one <path> per traced path. Each path is a list of <point>s with voxel
 * indices x, y, z (0-based) and calibrated coordinates xd, yd, zd. A path can start (or end) on
 * another path ("startson" + "startsindex"), which is how SNT stores branches.
 *
 * Chromosome numbers: a path named like "Chr 2", "chromosome2", "Bivalent 2", "SC2", "2" or tagged
 * "[chr2]" belongs to chromosome 2; paths named "Unassigned…" belong to none. If no path in the file
 * carries a chromosome name, each SNT tree (a path with its branches) becomes its own chromosome.
 */
(function () {
  const hex2 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
  /** Chromosome k's colour as #rrggbb: the palette's, or (with trace t) the one picked for it in the chromosome table. */
  const chromHex = (k, t) => { const c = t && t.colors && t.colors[k]; if (c) return c; const p = Colormaps.labelColor(k); return '#' + hex2(p[0]) + hex2(p[1]) + hex2(p[2]); };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = (v) => String(Math.round(v * 1e6) / 1e6);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const polyLen = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i], p[i - 1]); return s; };

  // ---------------------------------------------------------------- reading
  async function readText(file) { return (await readTextInfo(file)).text; }
  /** The XML of a .traces file, and whether the file was gzip-compressed (saving back keeps it that way). */
  async function readTextInfo(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      return { text: await new Response(s).text(), gzip: true };
    }
    return { text: new TextDecoder().decode(buf), gzip: false };
  }
  /**
   * Open .traces… (I/O tab): the browser's file dialog, one file or several, with a handle on each where there is one
   * (Chrome / Edge). The same as dropping them on the window: several files, or any file once there are nuclei regions,
   * go each to the nucleus whose region holds it (nuclei.js nucOpenTraces); one file with no regions becomes the image's
   * trace (openTracesFile). Until 2026-12-17 the I/O tab also had "Open trace files…", which always went to nuclei.
   */
  async function pickTraces(app) {
    const multi = true;
    const many = (items) => (items.length > 1 && app.nucOpenTraces ? app.nucOpenTraces(items) : app.openTracesFile(items[0].file, items[0].handle || null));
    if (window.showOpenFilePicker) {
      try {
        const hs = await window.showOpenFilePicker({ multiple: multi, types: [{ description: 'SNT traces (Fiji)', accept: { 'application/octet-stream': ['.traces', '.xml'] } }] });
        return many(await Promise.all(hs.map(async (handle) => ({ file: await handle.getFile(), handle }))));
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.traces,.xml'; inp.multiple = multi;
    inp.addEventListener('change', () => { if (inp.files.length) many([...inp.files].map((file) => ({ file }))); });
    inp.click();
  }

  /** µm per file unit; null = uncalibrated (pixels). */
  function unitToUm(u, spacing) {
    const s = String(u || '').trim().toLowerCase().replace('μ', 'µ');
    if (!s) return spacing && spacing.every((v) => Math.abs(v - 1) < 1e-9) ? null : 1;
    if (/^(pixels?|px|voxels?)$/.test(s)) return null;
    if (/^(nm|nanomet)/.test(s)) return 0.001;
    if (/^(mm|millimet)/.test(s)) return 1000;
    if (/^(m|meters?|metres?)$/.test(s)) return 1e6;
    return 1; // micron, microns, µm, um
  }

  function parse(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const perr = doc.getElementsByTagName('parsererror')[0];
    if (perr) throw new Error('the XML could not be parsed (' + perr.textContent.trim().split('\n')[0].slice(0, 120) + ')');
    const root = doc.documentElement;
    if (!root || root.nodeName !== 'tracings') throw new Error('it is not an SNT .traces file (no <tracings> element)');
    const num = (el, a, d) => { const v = el && el.getAttribute(a); return v == null || v === '' || !isFinite(+v) ? d : +v; };
    const ss = root.getElementsByTagName('samplespacing')[0], is = root.getElementsByTagName('imagesize')[0];
    const spacing = ss ? [num(ss, 'x', 1), num(ss, 'y', 1), num(ss, 'z', 1)] : null;
    const paths = [];
    for (const el of root.getElementsByTagName('path')) {
      const pts = [];
      for (const q of el.getElementsByTagName('point')) {
        pts.push({ x: num(q, 'x', NaN), y: num(q, 'y', NaN), z: num(q, 'z', 0), xd: num(q, 'xd', NaN), yd: num(q, 'yd', NaN), zd: num(q, 'zd', NaN) });
      }
      const a = (k) => { const v = el.getAttribute(k); return v == null || v === '' ? null : v; };
      paths.push({
        id: a('id'), name: a('name') || '', color: a('color'), pts,
        startson: a('startson'), startsindex: num(el, 'startsindex', NaN), endson: a('endson'), endsindex: num(el, 'endsindex', NaN),
        fitted: a('fitted'), fittedversionof: a('fittedversionof'), usefitted: a('usefitted') === 'true',
      });
    }
    return { spacing, units: ss ? ss.getAttribute('units') || '' : '', size: is ? [num(is, 'width', 0), num(is, 'height', 0), num(is, 'depth', 0)] : null, paths };
  }

  const CHR = /(?:^|[^a-z])(?:chr|chrom|chromosome|biv|bivalent|sc)\s*[#_.:-]?\s*(\d+)/i;
  const nameChrom = (name) => { const m = CHR.exec(name); if (m) return +m[1]; return /^\s*\d+\s*$/.test(name) ? +name : null; };
  const nameUnassigned = (name) => /^\s*(unassigned|unknown|piece)/i.test(name);

  /**
   * Turn parsed SNT paths into the tracer's data structure on the current volume.
   * Points are placed by voxel position, so a .traces file made on the same image (in Fiji, with
   * any calibration) lines up exactly.
   */
  function toTrace(T, app) {
    const sp = app.spacing, dims = app.dims, warnings = [];
    const fac = T.spacing ? unitToUm(T.units, T.spacing) : null;
    const fsp = T.spacing && fac ? T.spacing.map((v) => v * fac) : null; // file voxel size, µm
    if (!fsp) warnings.push('The file has no voxel size (pixel units): points were placed by voxel position.');
    else if (fsp.some((v, i) => Math.abs(v - sp[i]) > 0.02 * sp[i])) {
      warnings.push(`The file's voxel size (${fsp.map((v) => fmtNum(v)).join(' × ')} µm) differs from this image's (${sp.map((v) => fmtNum(v)).join(' × ')} µm): points were placed by voxel position.`);
    }
    if (T.size && T.size.some((v, i) => v && v !== dims[i])) {
      warnings.push(`The traces were made on a ${T.size.join(' × ')} image, but this one is ${dims.join(' × ')}. If one is a crop of the other, the traces will be shifted.`);
    }
    // voxel position (fractional, 0-based) -> µm in this volume
    const world = (q) => {
      let v;
      if (isFinite(q.xd) && isFinite(q.yd)) v = fsp ? [q.xd * fac / fsp[0], q.yd * fac / fsp[1], (isFinite(q.zd) ? q.zd * fac : 0) / fsp[2]] : [q.xd, q.yd, isFinite(q.zd) ? q.zd : 0];
      else v = [q.x, q.y, q.z];
      return [v[0] * sp[0], v[1] * sp[1], v[2] * sp[2]];
    };

    // fitted copies: use the fitted version only where the original asks for it
    const byId = new Map(T.paths.map((p) => [p.id, p]));
    const alias = new Map();
    const use = T.paths.filter((p) => {
      if (p.fittedversionof != null) {
        const o = byId.get(p.fittedversionof);
        if (o && o.usefitted) {
          // the fitted copy stands in for the original: same name (chromosome) and the same parent
          alias.set(o.id, p);
          if (o.name) p.name = o.name;
          if (p.startson == null && o.startson != null) { p.startson = o.startson; p.startsindex = NaN; }
          if (p.endson == null && o.endson != null) { p.endson = o.endson; p.endsindex = NaN; }
          return true;
        }
        return !o;
      }
      return !(p.usefitted && p.fitted != null && byId.has(p.fitted));
    }).filter((p) => p.pts.length >= 2);
    const skipped = T.paths.filter((p) => p.pts.length < 2 && p.fittedversionof == null).length;
    if (skipped) warnings.push(`${skipped} path${skipped > 1 ? 's' : ''} with a single point ${skipped > 1 ? 'were' : 'was'} skipped.`);
    if (use.length && use.every((p) => /^\s*homologue\b/i.test(p.name || ''))) {
      warnings.push('This is a homologues file (Save homologues…), made for measuring along each homologue: every synapsed stretch is in it twice, once per homologue, so its paths overlap here. To edit the traces, open the .traces file they were saved from.');
    }
    const ref = (id) => (id == null ? null : alias.get(id) || (use.includes(byId.get(id)) ? byId.get(id) : null));
    use.forEach((p, i) => { p.ix = i; p.w = p.pts.map(world); });

    // outside the volume?
    let out = 0, tot = 0;
    for (const p of use) for (const q of p.w) { tot++; if (q.some((v, k) => v < -0.5 * sp[k] || v > (dims[k] - 0.5) * sp[k])) out++; }
    if (out) warnings.push(`${Math.round((100 * out) / tot)} % of the points lie outside this image.`);

    // trees (a path plus the paths branching from it) and chromosome numbers
    const rootOf = (p) => { const seen = new Set(); while (p && !seen.has(p)) { seen.add(p); const q = ref(p.startson); if (!q) return p; p = q; } return p; };
    const trees = new Map();
    for (const p of use) { const r = rootOf(p); if (!trees.has(r)) trees.set(r, []); trees.get(r).push(p); }
    const named = use.some((p) => nameChrom(p.name) != null);
    let next = 0;
    const treeIx = new Map(), chromOf = new Map();
    for (const [r, ps] of trees) {
      treeIx.set(r, treeIx.size + 1);
      const tn = ps.map((p) => nameChrom(p.name)).find((k) => k != null);
      const treeChrom = nameUnassigned(r.name) ? 0 : tn != null ? tn : named ? 0 : ++next;
      for (const p of ps) { const k = nameChrom(p.name); chromOf.set(p, nameUnassigned(p.name) ? 0 : k != null ? k : treeChrom); }
    }

    // nodes at path ends and where other paths join; split paths there
    const splits = new Map(use.map((p) => [p, new Set([0, p.pts.length - 1])]));
    const joinTo = new Map(); // "path:index" of a child end -> the parent path and point index it joins
    const nearest = (P, q) => { let b = 0, bd = Infinity; P.w.forEach((w, i) => { const d = dist(w, q); if (d < bd) { bd = d; b = i; } }); return b; };
    for (const p of use) {
      for (const [on, idx, end] of [[p.startson, p.startsindex, 0], [p.endson, p.endsindex, p.pts.length - 1]]) {
        const P = ref(on);
        if (!P || P === p) continue;
        const i = idx >= 0 && idx < P.pts.length && !alias.has(on) ? Math.round(idx) : nearest(P, p.w[end]);
        splits.get(P).add(i);
        joinTo.set(p.ix + ':' + end, { P, i });
      }
    }
    // Unpaired axes ("Chromosome 3 axis a", as SynaptoSnap saves them). SNT stores only where an axis branches off;
    // its other end lies exactly on the end of the path it continues into: the synapsed part where the two axes pair
    // up again, or the trace named after "->" (a partner switch, "-> Chromosome 5 rail b"). Join them there again.
    const AX = /\baxis\s*([ab])\b/i, TO = /->\s*(?:chr|chrom|chromosome|biv|bivalent|sc)\s*[#_.:-]?\s*(\d+)\s*(rail|axis)\s*([ab])\b/i;
    for (const p of use) {
      const head = (p.name || '').split('->')[0], m = AX.exec(head), j = TO.exec(p.name || '');
      p.ax = m && chromOf.get(p) > 0 ? m[1].toLowerCase() : null;
      p.toRail = p.ax && j && j[2].toLowerCase() === 'rail' ? j[3].toLowerCase() : null;
    }
    const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3 && Math.abs(a[2] - b[2]) < 1e-3;
    // Tolerant joins (2026-12-17). An axis end that is not exactly on another path (moved a little in Fiji, or traced
    // there by hand) still joins the end it is meant for when it lies within JOIN_TOL of it: the end of a synapsed path
    // of its own chromosome (where it pairs up again), or of the chromosome its name continues into ("-> Chromosome
    // 5 rail b": a synapsed path; "-> Chromosome 5 axis a": that axis). Only path ends, never the middle, and never the
    // place the axis itself starts from. Each such join, and each end left loose although one of those lies within
    // 1 µm, is reported, since an analysis measuring along the homologues needs them joined.
    const JOIN_TOL = Math.max(0.2, 4 * Math.min(sp[0], sp[1])), NEAR = 1;
    const label = (P) => P.name || 'path ' + P.id, snapped = [], loose = [];
    for (const p of use) {
      if (!p.ax) continue;
      const tail = (p.name || '').split('->')[1] || '', to = TO.exec(p.name || ''), toK = nameChrom(tail);
      for (const end of [0, p.pts.length - 1]) {
        if (joinTo.has(p.ix + ':' + end)) continue; // where it branches off
        const q = p.w[end];
        let hit = null;
        for (const P of use) {
          // another axis only if listed earlier, so two axis ends never wait on each other
          if (P === p || (P.ax && P.ix > p.ix)) continue;
          const last = P.pts.length - 1, i = same(P.w[0], q) ? 0 : same(P.w[last], q) ? last : P.w.findIndex((w) => same(w, q));
          if (i < 0) continue;
          const score = (i === 0 || i === last ? 2 : 0) + (chromOf.get(P) === chromOf.get(p) || toK === chromOf.get(P) ? 1 : 0);
          if (!hit || score > hit.score) hit = { P, i, score };
        }
        if (!hit) {
          // the other end's join: the axis's own start, which this end must not fold back onto
          const other = joinTo.get(p.ix + ':' + (end ? 0 : p.pts.length - 1)), home = other ? other.P.w[other.i] : null;
          let best = null;
          for (const P of use) {
            if (P === p) continue;
            const kP = chromOf.get(P);
            const ok = to ? kP === +to[1] && (to[2].toLowerCase() === 'rail' ? !P.ax : P.ax === to[3].toLowerCase() && P.ix < p.ix) : !P.ax && kP === chromOf.get(p);
            if (!ok) continue;
            for (const i of [0, P.pts.length - 1]) {
              if (home && same(P.w[i], home)) continue;
              const d = dist(P.w[i], q);
              if (!best || d < best.d) best = { P, i, d };
            }
          }
          if (best && best.d <= JOIN_TOL) { hit = best; snapped.push(`"${label(p)}" onto "${label(best.P)}" (${fmtNum(best.d)} µm away)`); }
          else if (best && best.d <= NEAR) loose.push(`"${label(p)}", ${fmtNum(best.d)} µm from the end of "${label(best.P)}"`);
        }
        if (!hit) continue;
        splits.get(hit.P).add(hit.i);
        joinTo.set(p.ix + ':' + end, { P: hit.P, i: hit.i });
        p.joined = (p.joined || new Set()).add(end);
      }
    }
    const many = (a, one, more) => (a.length > 1 ? more : one);
    if (snapped.length) warnings.push(`${snapped.length} axis end${many(snapped, ' was', 's were')} a little off the trace ${many(snapped, 'it ends', 'they end')} on (within ${fmtNum(JOIN_TOL)} µm) and ${many(snapped, 'was', 'were')} joined to it: ${snapped.join('; ')}. Saving writes ${many(snapped, 'it', 'them')} joined exactly.`);
    if (loose.length) warnings.push(`${loose.length} axis end${many(loose, ' is', 's are')} loose, near where ${many(loose, 'it', 'they')} might belong but too far to join without asking (over ${fmtNum(JOIN_TOL)} µm): ${loose.join('; ')}. A homologue cannot be measured across a loose end: if ${many(loose, 'it belongs', 'they belong')} there, join ${many(loose, 'it', 'them')} with Trace.`);
    const nodeId = new Map(), nodes = {};
    const nodeOf = (p, i) => {
      let P = p, k = i;
      for (let g = 0; g < 50; g++) { const j = joinTo.get(P.ix + ':' + k); if (!j) break; P = j.P; k = j.i; }
      const key = P.ix + ':' + k;
      if (!nodeId.has(key)) { nodes[nodeId.size] = P.w[k]; nodeId.set(key, nodeId.size); }
      return nodeId.get(key);
    };
    const tol = 0.5 * Math.min(sp[0], sp[1]);
    const edges = [], edgeChrom = [], edgeChain = [];
    for (const p of use) {
      const cut = [...splits.get(p)].sort((a, b) => a - b);
      for (let j = 1; j < cut.length; j++) {
        const ia = cut[j - 1], ib = cut[j], na = nodeOf(p, ia), nb = nodeOf(p, ib);
        let pts = p.w.slice(ia, ib + 1);
        // a branch that starts or ends a little away from its parent: draw the connection
        if (dist(nodes[na], pts[0]) > tol) pts = [nodes[na], ...pts];
        if (dist(nodes[nb], pts[pts.length - 1]) > tol) pts = [...pts, nodes[nb]];
        const e = { a: na, b: nb, length: polyLen(pts), pts, vox: null, isum: 0, icnt: 0 };
        if (p.ax) {
          e.ax = p.ax;
          // the rail of another chromosome's synapsed end this axis goes on as
          const last = p.pts.length - 1;
          if (p.toRail && p.joined && p.joined.has(last) && ib === last) e.to = { n: nb, r: p.toRail };
          else if (p.toRail && p.joined && p.joined.has(0) && !p.joined.has(last) && ia === 0) e.to = { n: na, r: p.toRail };
        }
        edges.push(e);
        edgeChrom.push(chromOf.get(p));
        edgeChain.push(treeIx.get(rootOf(p)));
      }
    }

    // voxels along each edge, and a thin tube around all of them (the mask labels spread into). The tube covers only the
    // paths' bounding box (tube.box): a whole-image one took ~0.5 GB per file on a large stack.
    const { W, H, D } = { W: dims[0], H: dims[1], D: dims[2] }, P = W * H;
    const step = 0.4 * Math.min(sp[0], sp[1], sp[2]);
    const rx = Math.max(1, Math.round(0.06 / sp[0])), ry = Math.max(1, Math.round(0.06 / sp[1])), rz = Math.max(1, Math.round(0.12 / sp[2]));
    let bx0 = W, by0 = H, bz0 = D, bx1 = -1, by1 = -1, bz1 = -1;
    for (const e of edges) {
      const set = new Set();
      for (let i = 1; i < e.pts.length; i++) {
        const a = e.pts[i - 1], b = e.pts[i], n = Math.max(1, Math.ceil(dist(a, b) / step));
        for (let k = i === 1 ? 0 : 1; k <= n; k++) {
          const t = k / n, x = Math.round((a[0] + (b[0] - a[0]) * t) / sp[0]), y = Math.round((a[1] + (b[1] - a[1]) * t) / sp[1]), z = Math.round((a[2] + (b[2] - a[2]) * t) / sp[2]);
          if (x >= 0 && x < W && y >= 0 && y < H && z >= 0 && z < D) {
            set.add(z * P + y * W + x);
            if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; if (z < bz0) bz0 = z; if (z > bz1) bz1 = z;
          }
        }
      }
      e.vox = Int32Array.from(set);
    }
    const tb = bx1 < 0 ? { x0: 0, y0: 0, z0: 0, w: 1, h: 1, d: 1, W, H, D } : (() => {
      const x0 = Math.max(0, bx0 - rx), y0 = Math.max(0, by0 - ry), z0 = Math.max(0, bz0 - rz);
      return { x0, y0, z0, w: Math.min(W, bx1 + rx + 1) - x0, h: Math.min(H, by1 + ry + 1) - y0, d: Math.min(D, bz1 + rz + 1) - z0, W, H, D };
    })();
    const tube = new Uint8Array(tb.w * tb.h * tb.d), TP = tb.w * tb.h;
    for (const e of edges) {
      for (const v of e.vox) {
        const z0 = (v / P) | 0, r0 = v - z0 * P, y0 = (r0 / W) | 0, x0 = r0 - y0 * W;
        for (let dz = -rz; dz <= rz; dz++) {
          const z = z0 + dz; if (z < tb.z0 || z >= tb.z0 + tb.d) continue;
          for (let dy = -ry; dy <= ry; dy++) {
            const y = y0 + dy; if (y < tb.y0 || y >= tb.y0 + tb.h) continue;
            for (let dx = -rx; dx <= rx; dx++) {
              const x = x0 + dx; if (x < tb.x0 || x >= tb.x0 + tb.w) continue;
              if ((dx / rx) ** 2 + (dy / ry) ** 2 + (dz / rz) ** 2 <= 1) tube[(z - tb.z0) * TP + (y - tb.y0) * tb.w + (x - tb.x0)] = 1;
            }
          }
        }
      }
    }
    const n = Math.max(0, ...edgeChrom);
    // colours picked in the chromosome table come back from the paths SynaptoSnap names "Chromosome N" (other
    // names keep the palette, so a Fiji file whose paths are all one SNT colour does not make them all alike)
    const colors = {};
    for (const p of use) {
      const m = /^Chromosome (\d+)$/.exec(p.name || ''), c = /^#[0-9a-f]{6}/i.exec(p.color || '');
      if (m && c && c[0].toLowerCase() !== chromHex(+m[1])) colors[+m[1]] = c[0].toLowerCase();
    }
    return {
      edges, nodes, edgeChrom: Int32Array.from(edgeChrom), edgeChain: Int32Array.from(edgeChain), tube: { box: tb, data: tube }, warnings, n,
      nPaths: use.length, nTrees: trees.size, named, nUnassigned: edgeChrom.filter((k) => !k).length, colors,
    };
  }

  // ---------------------------------------------------------------- writing
  const DTD = `<!DOCTYPE tracings [
  <!ELEMENT tracings       (samplespacing,imagesize,path*,fill*)>
  <!ELEMENT imagesize      EMPTY>
  <!ELEMENT samplespacing  EMPTY>
  <!ELEMENT path           (point+)>
  <!ELEMENT point          EMPTY>
  <!ELEMENT fill           (node*)>
  <!ELEMENT node           EMPTY>
  <!ATTLIST samplespacing  x                 CDATA           #REQUIRED>
  <!ATTLIST samplespacing  y                 CDATA           #REQUIRED>
  <!ATTLIST samplespacing  z                 CDATA           #REQUIRED>
  <!ATTLIST samplespacing  units             CDATA           #REQUIRED>
  <!ATTLIST imagesize      width             CDATA           #REQUIRED>
  <!ATTLIST imagesize      height            CDATA           #REQUIRED>
  <!ATTLIST imagesize      depth             CDATA           #REQUIRED>
  <!ATTLIST path           id                CDATA           #REQUIRED>
  <!ATTLIST path           primary           CDATA           #IMPLIED>
  <!ATTLIST path           name              CDATA           #IMPLIED>
  <!ATTLIST path           startson          CDATA           #IMPLIED>
  <!ATTLIST path           startsindex       CDATA           #IMPLIED>
  <!ATTLIST path           startsx           CDATA           #IMPLIED>
  <!ATTLIST path           startsy           CDATA           #IMPLIED>
  <!ATTLIST path           startsz           CDATA           #IMPLIED>
  <!ATTLIST path           endson            CDATA           #IMPLIED>
  <!ATTLIST path           endsindex         CDATA           #IMPLIED>
  <!ATTLIST path           endsx             CDATA           #IMPLIED>
  <!ATTLIST path           endsy             CDATA           #IMPLIED>
  <!ATTLIST path           endsz             CDATA           #IMPLIED>
  <!ATTLIST path           reallength        CDATA           #IMPLIED>
  <!ATTLIST path           usefitted         (true|false)    #IMPLIED>
  <!ATTLIST path           fitted            CDATA           #IMPLIED>
  <!ATTLIST path           fittedversionof   CDATA           #IMPLIED>
  <!ATTLIST path           swctype           CDATA           #IMPLIED>
  <!ATTLIST path           color             CDATA           #IMPLIED>
  <!ATTLIST path           channel           CDATA           #IMPLIED>
  <!ATTLIST path           frame             CDATA           #IMPLIED>
  <!ATTLIST path           spines            CDATA           #IMPLIED>
  <!ATTLIST path           canvasoffsetx     CDATA           #IMPLIED>
  <!ATTLIST path           canvasoffsety     CDATA           #IMPLIED>
  <!ATTLIST path           canvasoffsetz     CDATA           #IMPLIED>
  <!ATTLIST point          x                 CDATA           #REQUIRED>
  <!ATTLIST point          y                 CDATA           #REQUIRED>
  <!ATTLIST point          z                 CDATA           #REQUIRED>
  <!ATTLIST point          xd                CDATA           #IMPLIED>
  <!ATTLIST point          yd                CDATA           #IMPLIED>
  <!ATTLIST point          zd                CDATA           #IMPLIED>
  <!ATTLIST point          tx                CDATA           #IMPLIED>
  <!ATTLIST point          ty                CDATA           #IMPLIED>
  <!ATTLIST point          tz                CDATA           #IMPLIED>
  <!ATTLIST point          r                 CDATA           #IMPLIED>
  <!ATTLIST fill           id                CDATA           #REQUIRED>
  <!ATTLIST fill           frompaths         CDATA           #IMPLIED>
  <!ATTLIST fill           metric            CDATA           #REQUIRED>
  <!ATTLIST fill           threshold         CDATA           #REQUIRED>
  <!ATTLIST fill           volume            CDATA           #IMPLIED>
  <!ATTLIST node           id                CDATA           #REQUIRED>
  <!ATTLIST node           x                 CDATA           #REQUIRED>
  <!ATTLIST node           y                 CDATA           #REQUIRED>
  <!ATTLIST node           z                 CDATA           #REQUIRED>
  <!ATTLIST node           previousid        CDATA           #IMPLIED>
  <!ATTLIST node           distance          CDATA           #REQUIRED>
  <!ATTLIST node           status            (open|closed)   #REQUIRED>
]>`;

  /**
   * Ordered point lists for a set of edges and bridges: walks from free ends, continuing as
   * straight as possible through junctions. A clean chromosome gives exactly one list.
   * withSeq: each list as { pts, seq: [{ it, n }] }, the items in the order walked and how many points each gave
   * (its own count; each after the first shares its first point with the one before).
   */
  function trails(items, withSeq = false) {
    const adj = new Map();
    items.forEach((it, j) => { for (const n of [it.a, it.b]) { if (!adj.has(n)) adj.set(n, []); adj.get(n).push(j); } });
    const used = new Uint8Array(items.length), out = [];
    const free = (n) => adj.get(n).filter((j) => !used[j]).length;
    const oriented = (it, from) => (it.a === from ? it.pts : it.pts.slice().reverse());
    for (;;) {
      let start = null;
      for (const [n] of adj) if (free(n) === 1) { start = n; break; }
      if (start == null) for (const [n] of adj) if (free(n)) { start = n; break; }
      if (start == null) break;
      let cur = start, pts = [];
      const seq = [];
      for (;;) {
        const opts = adj.get(cur).filter((j) => !used[j]);
        if (!opts.length) break;
        let best = opts[0];
        if (opts.length > 1 && pts.length >= 2) {
          const a = pts[pts.length - 2], b = pts[pts.length - 1], din = [b[0] - a[0], b[1] - a[1]];
          let bc = -Infinity;
          for (const j of opts) {
            const q = oriented(items[j], cur), k = Math.min(q.length - 1, 3), d = [q[k][0] - q[0][0], q[k][1] - q[0][1]];
            const c = (din[0] * d[0] + din[1] * d[1]) / (Math.hypot(...din) * Math.hypot(...d) || 1);
            if (c > bc) { bc = c; best = j; }
          }
        }
        used[best] = 1;
        const it = items[best], q = oriented(it, cur);
        pts = pts.length ? pts.concat(q.slice(1)) : q.slice();
        seq.push({ it, n: q.length });
        cur = it.a === cur ? it.b : it.a;
      }
      if (pts.length >= 2) out.push(withSeq ? { pts, seq } : pts);
    }
    return out;
  }

  /**
   * The .traces XML of the trace. Each chromosome's synapsed part (the SC) is one path, "Chromosome N" (more if it is
   * in pieces: "Chromosome N (part 2)"…), exactly as before splits existed. Where a trace splits into its two unpaired
   * axes, each axis is a further path, "Chromosome N axis a" / "… axis b", stored as an SNT branch of the synapsed
   * path it splits off (startson / startsindex), so SNT shows each chromosome as one tree. SNT keeps a single parent
   * per path, so where an axis pairs up again, or ends on another chromosome's trace (a partner switch), that end
   * is only placed exactly on the other path's end, and a partner switch is named after it: "Chromosome 3 axis a ->
   * Chromosome 5 rail b". Reading the file back (toTrace) joins them again from that.
   */
  function write(app, o = {}) {
    const t = app.trace, E = t.edges, sp = app.spacing, dims = app.dims;
    const has = (i, k) => t.edgeChrom[i] === k || t.edgeChrom2[i] === k;
    const axOf = (e) => (e && (e.ax === 'a' || e.ax === 'b') ? e.ax : null);
    let K = 0;
    for (let i = 0; i < E.length; i++) K = Math.max(K, t.edgeChrom[i], t.edgeChrom2[i]);
    const groups = [];
    const itemsOf = (es, inSet) => {
      const touch = new Set();
      for (const i of es) { touch.add(E[i].a); touch.add(E[i].b); }
      return [
        ...es.map((i) => ({ a: E[i].a, b: E[i].b, pts: E[i].pts, i })),
        ...t.bridges.filter((b) => b.on !== false && (b.user ? touch.has(b.a) && touch.has(b.b) : inSet(b.ea) && inSet(b.eb))).map((b) => ({ a: b.a, b: b.b, pts: [b.pa, b.pb] })),
      ];
    };
    // where another chromosome's synapsed part ends: an axis of chromosome k ending there goes on as one of its rails,
    // so each such end stays its own (two axes of k ending on one section are not one path through it)
    const scAt = new Map();
    E.forEach((e, i) => { if (axOf(e)) return; for (const c of [t.edgeChrom[i], t.edgeChrom2[i]]) if (c > 0) for (const n of [e.a, e.b]) { if (!scAt.has(n)) scAt.set(n, new Set()); scAt.get(n).add(c); } });
    const foreignEnd = (n, k) => { const s = scAt.get(n); return !!s && !s.has(k); };
    for (let k = 1; k <= K; k++) {
      const es = E.map((_, i) => i).filter((i) => has(i, k));
      if (!es.length) continue;
      const kind = (x) => (i) => has(i, k) && axOf(E[i]) === x;
      const axes = [];
      for (const x of ['a', 'b']) {
        const ax = es.filter(kind(x));
        if (!ax.length) continue;
        const items = itemsOf(ax, kind(x)).map((it, j) => (j < ax.length ? Object.assign(it, { a: foreignEnd(it.a, k) ? it.a + '|e' + ax[j] : it.a, b: foreignEnd(it.b, k) ? it.b + '|e' + ax[j] : it.b }) : it));
        axes.push({ x, items });
      }
      groups.push({ k, name: 'Chromosome ' + k, color: chromHex(k, t), items: itemsOf(es.filter(kind(null)), kind(null)), axes });
    }
    if (o.unassigned) {
      const byChain = new Map();
      E.forEach((_, i) => { if (!t.edgeChrom[i] && !t.edgeChrom2[i]) { const c = t.edgeChain ? t.edgeChain[i] : i; if (!byChain.has(c)) byChain.set(c, []); byChain.get(c).push(i); } });
      let n = 0;
      for (const es of byChain.values()) { const s = new Set(es); groups.push({ name: 'Unassigned piece ' + ++n, color: '#9aa0a6', items: itemsOf(es, (i) => s.has(i)), axes: [] }); }
    }
    // where an axis ends on another chromosome's trace: "Chromosome 5 rail b" (its synapsed end) or "Chromosome 5 axis a"
    const key = (p) => p.map((v) => v.toFixed(4)).join(',');
    const farJoin = new Map();
    E.forEach((e, i) => {
      const x = axOf(e), k = t.edgeChrom[i];
      if (!x || !(k > 0)) return;
      for (const n of [e.a, e.b]) {
        if (!t.nodes[n]) continue;
        // only where this axis ends on another trace (not where it leaves its own split: a synapsed part of it is there)
        let ownSC = 0;
        E.forEach((f, j) => { if ((f.a === n || f.b === n) && has(j, k) && !axOf(f)) ownSC++; });
        if (ownSC) continue;
        // other chromosomes' segments at that node: a synapsed end (or a split of it) means a rail, a lone axis end that axis
        const at = new Map();
        E.forEach((f, j) => {
          const L = t.edgeChrom[j];
          if (j === i || !(L > 0) || L === k || (f.a !== n && f.b !== n)) return;
          if (!at.has(L)) at.set(L, { s: 0, a: 0, b: 0 });
          at.get(L)[axOf(f) || 's']++;
        });
        // a synapsed end there wins over other chromosomes' axes arriving at it too (they go on as its other rail;
        // with three chromosomes at one end the first one found used to be named, possibly the other axis)
        const opts = [...at].sort(([p, c], [q, d]) => (d.s ? 1 : 0) - (c.s ? 1 : 0) || p - q);
        // per segment and end: two axes of one chromosome and letter can end at the same place as different rails
        // (until 2026-12-17 this was per chromosome, letter and place, and the second took the first one's rail)
        for (const [L, c] of opts) {
          const label = c.s ? `Chromosome ${L} rail ${e.to && e.to.n === n ? e.to.r : c.a && !c.b ? 'b' : 'a'}` : `Chromosome ${L} axis ${c.a ? 'a' : 'b'}`;
          if (!farJoin.has(i + '|' + key(t.nodes[n]))) farJoin.set(i + '|' + key(t.nodes[n]), label);
        }
      }
    });
    const P = pathWriter(sp), lines = P.lines, emit = P.emit, scPaths = [];
    for (const g of groups) {
      trails(g.items).forEach((pts, j) => {
        const pid = emit(j ? `${g.name} (part ${j + 1})` : g.name, g.color, pts, 'primary="true"');
        if (g.k) scPaths.push({ id: pid, k: g.k, pts });
      });
    }
    // the unpaired axes, each a branch of the synapsed path it splits off
    const onSC = (k, p) => {
      for (const s of scPaths) if (s.k === k) for (let i = 0; i < s.pts.length; i++) if (Math.abs(s.pts[i][0] - p[0]) < 1e-4 && Math.abs(s.pts[i][1] - p[1]) < 1e-4 && Math.abs(s.pts[i][2] - p[2]) < 1e-4) return { id: s.id, i };
      return null;
    };
    for (const g of groups) {
      for (const A of g.axes) {
        const tr = trails(A.items, true);
        tr.forEach(({ pts: pts0, seq }, j) => {
          // the segments at its two ends (a gap link there has none)
          let pts = pts0, on = onSC(g.k, pts[0]), ends = [seq[0].it.i, seq[seq.length - 1].it.i];
          const onEnd = onSC(g.k, pts[pts.length - 1]);
          const flip = () => { pts = pts.slice().reverse(); ends = [ends[1], ends[0]]; };
          // start where it splits off (the first synapsed part, if it pairs up again with a later one)
          if (onEnd && (!on || onEnd.id < on.id)) { flip(); on = onEnd; }
          const farAt = (end) => (ends[end] == null ? undefined : farJoin.get(ends[end] + '|' + key(end ? pts[pts.length - 1] : pts[0])));
          let far = farAt(1);
          if (!far && !on && farAt(0)) { flip(); far = farAt(1); }
          const name = `${g.name} axis ${A.x}` + (tr.length > 1 ? ` (part ${j + 1})` : '') + (far ? ' -> ' + far : '');
          emit(name, g.color, pts, on ? `startson="${on.id}" startsindex="${on.i}"` : 'primary="true"');
        });
      }
    }
    return { xml: xmlDoc(sp, dims, lines), nPaths: P.count(), nGroups: groups.length };
  }

  /** Writes <path> elements: emit(name, '#rrggbb', points in µm, attributes placing it) returns its id. */
  function pathWriter(sp) {
    const lines = [];
    let id = 1; // SNT numbers paths from 1
    const emit = (name, color, pts, rel) => {
      // attributes as SNT itself writes them: SNT reads spines with Integer.parseInt (spines="false" made
      // SNT 5 refuse the file: "NumberFormatException: For input string: "false""), colours as #rrggbbaa
      lines.push(`  <path id="${id}" swctype="0" color="${color}ff" channel="1" frame="1" spines="0" ${rel} usefitted="false" name="${esc(name)}" reallength="${fmt(polyLen(pts))}">`);
      for (const p of pts) lines.push(`    <point x="${Math.round(p[0] / sp[0])}" y="${Math.round(p[1] / sp[1])}" z="${Math.round(p[2] / sp[2])}" xd="${fmt(p[0])}" yd="${fmt(p[1])}" zd="${fmt(p[2])}"/>`);
      lines.push('  </path>');
      return id++;
    };
    return { lines, emit, count: () => id - 1 };
  }
  const xmlDoc = (sp, dims, lines) => `<?xml version="1.0" encoding="UTF-8"?>\n${DTD}\n<tracings>\n  <samplespacing x="${fmt(sp[0])}" y="${fmt(sp[1])}" z="${fmt(sp[2])}" units="µm"/>\n  <imagesize width="${dims[0]}" height="${dims[1]}" depth="${dims[2]}"/>\n${lines.join('\n')}\n</tracings>\n`;

  /**
   * Save homologues… (2026-12-17): a separate .traces file for measuring along the homologues, e.g. where HEI10
   * foci lie along each one and how far apart they are. Each homologue is one path from end to end
   * ("Homologue 3a"), through its synapsed stretches and its unpaired axis alike, so it does not break where the
   * SC splits; after a partner switch it goes on along the other chromosome ("Homologue 3a + 5b": 3a goes on as rail
   * b of chromosome 5). A synapsed stretch is in it twice, once in each of its two homologues, at the same points.
   * A homologue traced in pieces (a gap nobody joined) has parts: "Homologue 3a (part 2)". The trace file itself is
   * unchanged by this, and SynaptoSnap does not read this file back as traces (it warns).
   */
  function writeHomologs(app) {
    const t = app.trace, sp = app.spacing, H = window.traceHomologPaths ? window.traceHomologPaths(t) : [];
    const P = pathWriter(sp), hex = (c) => '#' + c.map((v) => hex2(v)).join('');
    for (const x of H) {
      const also = x.members.filter((m) => m !== String(x.k) + x.r);
      const name = 'Homologue ' + x.name + (also.length ? ' + ' + also.join(' + ') : '');
      x.parts.forEach((q, j) => P.emit(name + (x.parts.length > 1 ? ` (part ${j + 1})` : ''), hex(x.color), q.pts, 'primary="true"'));
    }
    return { xml: xmlDoc(sp, app.dims, P.lines), nPaths: P.count(), nHomologs: H.length };
  }

  async function gzip(text) {
    return await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  }

  window.SNTTraces = { readText, readTextInfo, pickTraces, parse, toTrace, write, writeHomologs, trails, gzip, nameChrom, unitToUm };

  // ---------------------------------------------------------------- App integration
  Object.assign(App.prototype, {
    /**
     * Load an SNT .traces file as the trace. handle: a FileSystemFileHandle on it (Chrome / Edge, from the Open
     * dialog, the import button or a drop): then Save writes the edited trace back to that file.
     */
    async importTraces(file, handle = null, o = {}) {
      if (!this.dims) return this.toast('Open the image the traces were made on first, then import the .traces file.', 'warn');
      const t0 = this.trace;
      if (!o.force && t0 && this.traceUnsaved() && !confirm('The current trace has changes that are not saved to a file. Replace it with the imported one anyway?')) return;
      if (!o.force && t0 && !this.traceUnsaved() && t0.undo && t0.undo.length && !confirm('Replace the current trace, including your edits, with the imported one?')) return;
      let R, info;
      try { info = o.parsed ? o.parsed : await readTextInfo(file); R = o.trace || toTrace(parse(info.text), this); } catch (e) { return this.error('Could not read ' + file.name + ': ' + e.message); }
      if (!R.edges.length) return this.error(file.name + ' has no paths with at least two points.');
      const base = file.name.replace(/\.traces$/i, '');
      const ctx = this.proc.makeCtx(this.dims, this.spacing);
      // a nucleus selected (Analyze › Nuclei): its labels go into the labels layer all nuclei share, and its tube stays
      // the size of its paths; otherwise a whole-image tube and labels layer, as before
      const reg = this.nucActive ? this.nucActive() : null;
      let labels, mask = null, maskLocal = null;
      if (reg) {
        maskLocal = R.tube; labels = this.nucLabelsLayer();
        if (t0 && t0.maskLocal && t0.labelsLayer === labels) this.nucClearLabels(t0); // the trace it replaces: its labels go
      } else {
        // the trace it replaces: the layers made when it was opened go with it (its labels would still show)
        if (t0) for (const L of [t0.labelsLayer, t0.maskLayer]) if (L && L.madeForTrace === t0 && this.layers.includes(L)) this.removeLayer(L.id);
        const tube = this.roiPaste(R.tube.data, R.tube.box);
        mask = this.addLayer({ name: 'Trace tube · ' + base, kind: 'mask', data: tube, silent: true });
        mask.disp.visible = false;
        labels = this.addLayer({ name: 'Chromosomes · ' + base, kind: 'labels', data: this.tracer.floodLabels(tube, ctx, R.edges, R.edgeChrom), silent: true, disp: { visible: false } }); // hidden until shown
      }
      const w = Math.max(4 * Math.min(this.spacing[0], this.spacing[1]), 0.1);
      this.trace = {
        edges: R.edges, nodes: R.nodes, bridges: [], edgeChrom: R.edgeChrom, edgeChrom2: new Int32Array(R.edges.length),
        edgeChain: R.edgeChain, gapCands: [], mode: 'imported', nChains: R.nTrees, warnings: R.warnings, n: Math.max(DEFAULT_CHROMOSOMES, R.n), // at least the usual number: missing ones show as to do
        params: { width: w, maxGap: 0, maxBend: Math.PI / 3, minLen: 0, zPenalty: 1, zRef: Math.max(0.2, 3 * this.spacing[2]) },
        labelsLayer: labels, maskLayer: mask, maskLocal, visible: true, sel: null, undo: [], shared: false, clickMode: 'trace', active: 1, anchor: null,
        version: this.tracer.VERSION, source: file.name, nPaths: R.nPaths, named: R.named,
        // the file this trace is saved to (handle: null where the browser cannot write files), and the edit count at the last save
        file: { handle, name: file.name, gzip: info.gzip, fromImport: true }, edits: 0, savedEdits: 0,
        colors: R.colors || {}, // chromosome colours picked in the table (saved as the paths' colours)
      };
      for (const L of [mask, reg ? null : labels]) if (L) L.madeForTrace = this.trace;
      this.selectedLabel = 0;
      // the labels were just filled from these paths (a nucleus: filled now, in its region): edits refresh only what they change
      if (reg) this.traceRefreshLabels(true); else this.traceLabelsInit();
      this.traceSummary();
      this.layersChanged();
      if (o.quiet) return R;
      this.ui.showTab('analyze');
      this.ui.refreshTrace();
      this.requestRender();
      this.status(`Imported ${R.nPaths} path${R.nPaths === 1 ? '' : 's'} from ${file.name}`);
      this.toast(`Imported ${R.nPaths} SNT path${R.nPaths === 1 ? '' : 's'} as ${R.n} chromosome${R.n === 1 ? '' : 's'}` + (reg ? ' for ' + reg.name : ''));
      return R;
    },
    /** True when the trace has edits made since it was made, opened from a file or last saved. */
    traceUnsaved() {
      const t = this.trace;
      return !!t && (t.edits || 0) > (t.savedEdits || 0);
    },
    /**
     * Save: write the trace back to its file, i.e. the .traces file it was opened from or last saved to with
     * Save as… (Chrome / Edge). Everything is written, unassigned pieces included, so nothing in the file is lost
     * that is still in the trace. Without such a file (other browsers, or a trace made here) this is Save as….
     */
    async saveTraces() {
      const t = this.trace;
      if (!t) return this.toast('Trace or import chromosomes first');
      const f = t.file;
      if (!f || !f.handle) return this.saveTracesAs({ unassigned: true });
      if (f.fromImport && !f.confirmed && !(await this.ui.confirmDialog('Replace ' + f.name + '?',
        `Save writes the traces as they are now in SynaptoSnap into ${f.name}: one path per chromosome ("Chromosome N"), its unpaired axes where it splits as branches of it ("Chromosome N axis a"), and the unassigned pieces ("Unassigned piece N").\n\nOther things SNT may have stored in that file (its own path names, tags, fitted paths) are not kept. To keep the original as it is, cancel and use Save as… instead.`, 'Replace'))) return;
      try {
        // asked on the click (the browser shows "Save changes to …?" once per file)
        if ((await f.handle.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await f.handle.requestPermission({ mode: 'readwrite' })) !== 'granted') {
          return this.toast(`No permission to change ${f.name}. Use Save as… to save it under another name.`, 'warn');
        }
        f.confirmed = true;
        const r = write(this, { unassigned: true });
        if (!r.nPaths) return this.toast('There are no traces to save');
        const edits = t.edits || 0;
        await writeToHandle(f.handle, f.gzip ? await gzip(r.xml) : new Blob([r.xml], { type: 'application/xml' }));
        t.savedEdits = edits;
        this.ui.refreshTraceFile();
        this.status(`Saved ${r.nPaths} SNT path${r.nPaths === 1 ? '' : 's'} to ${f.name}`);
      } catch (e) { this.error(`Could not save ${f.name}: ${e.message}`); }
    },
    /**
     * Save as…: a new .traces file, with the name and folder chosen in the browser's save dialog (Chrome / Edge);
     * the trace is then saved to that file by Save. Other browsers ask for a name and download the file.
     * o.unassigned: also save the pieces not assigned to a chromosome.
     */
    async saveTracesAs(o = {}) {
      const t = this.trace;
      if (!t) return this.toast('Trace or import chromosomes first');
      const r = write(this, o);
      if (!r.nPaths) return this.toast(o.unassigned ? 'There are no traces to save' : 'No chromosomes are assigned yet — assign some, or tick "Include unassigned pieces"');
      // a nucleus's trace is named after the image and the nucleus ("image_Nucleus 3.traces")
      const reg = this.nucActive ? this.nucActive() : null;
      const base = t.file ? t.file.name.replace(/\.traces$/i, '') : (this.vol ? this.vol.name : 'volume') + (reg ? '_' + reg.name : '');
      const edits = t.edits || 0;
      let res;
      try {
        res = await saveFileAs(() => gzip(r.xml), base + (t.file && t.file.fromImport ? '_edited' : '') + '.traces',
          { description: 'SNT traces (Fiji)', mime: 'application/octet-stream', ext: ['.traces'] });
      } catch (e) { return this.error('Could not save the traces: ' + e.message); }
      if (!res) return;
      // the trace now belongs to the new file; a download only counts as saved when there is no file to write to
      if (res.handle) { t.file = { handle: res.handle, name: res.name, gzip: true, confirmed: true }; t.savedEdits = edits; }
      else if (!t.file || !t.file.handle) { t.file = { handle: null, name: res.name, gzip: true, downloaded: true }; t.savedEdits = edits; }
      this.ui.refreshTraceFile();
      this.status(`Saved ${r.nPaths} SNT path${r.nPaths === 1 ? '' : 's'} to ${res.name}` + (res.handle ? '' : ' (in your downloads)'));
    },
    exportTraces(o = {}) { return this.saveTracesAs(o); },
    /**
     * Save homologues…: the homologues file (writeHomologs) next to the trace's, "{trace}_homologues.traces". It is a
     * copy for measuring, so the trace keeps saving to its own file and nothing is marked saved.
     */
    async saveHomologsAs() {
      const t = this.trace;
      if (!t) return this.toast('Trace or import chromosomes first');
      const r = writeHomologs(this);
      if (!r.nPaths) return this.toast('No chromosomes are assigned yet: there are no homologues to save');
      const reg = this.nucActive ? this.nucActive() : null;
      const base = t.file ? t.file.name.replace(/\.traces$/i, '').replace(/_edited$/, '') : (this.vol ? this.vol.name : 'volume') + (reg ? '_' + reg.name : '');
      let res;
      try {
        res = await saveFileAs(() => gzip(r.xml), base + '_homologues.traces', { description: 'SNT traces (Fiji)', mime: 'application/octet-stream', ext: ['.traces'] });
      } catch (e) { return this.error('Could not save the homologues: ' + e.message); }
      if (!res) return;
      this.status(`Saved ${r.nHomologs} homologue${r.nHomologs === 1 ? '' : 's'} (${r.nPaths} path${r.nPaths === 1 ? '' : 's'}) to ${res.name}` + (res.handle ? '' : ' (in your downloads)'));
    },
  });
})();

/* SynaptoSnap integration tests — the runner (tests/index.html loads it, then the specs).

   Every test gets a fresh copy of the real app (../index.html?test) in a frame, and drives it as a user would: real
   pointer events on the views, clicks on buttons and rows, key presses, files opened through the app's own open
   path. Saving is caught by a stand-in for the browser's save dialog (ctx.saved), so nothing is written to disk.
   A test fails on a broken expectation, on a timeout, or on any error the app reports (an exception, an unhandled
   promise rejection, console.error or app.error) that the test did not declare with ctx.allowErrors().

   Specs:  describe('Area', () => { it('does this', async (ctx) => { ... expect(x).toBe(y); }); });
   See tests/README.md for the helpers on ctx. */
(function () {
  'use strict';
  const suites = [];
  let curSuite = null;

  window.describe = (name, fn) => {
    const s = { name, tests: [], beforeEach: [] };
    suites.push(s);
    const prev = curSuite; curSuite = s;
    try { fn(); } finally { curSuite = prev; }
  };
  /** it(name, fn, { timeout (ms, default 60 s), slow: true (left out of quick runs) }) */
  window.it = (name, fn, o = {}) => { if (!curSuite) throw new Error('it() outside describe()'); curSuite.tests.push({ name, fn, o }); };
  window.beforeEach = (fn) => curSuite.beforeEach.push(fn);

  // ------------------------------------------------------------------ expectations
  class AssertionError extends Error {}
  class SkipError extends Error {}
  const show = (v) => {
    if (typeof v === 'number' || typeof v === 'boolean' || v == null) return String(v);
    try {
      const s = JSON.stringify(v, (k, x) => (x instanceof Set ? [...x] : x instanceof Map ? [...x] : ArrayBuffer.isView(x) ? Array.from(x.slice(0, 12)) : x));
      return s && s.length > 300 ? s.slice(0, 300) + '…' : s;
    } catch (e) { return String(v); }
  };
  const deepEq = (a, b) => show(a) === show(b) || JSON.stringify(a) === JSON.stringify(b);
  window.expect = (v, label = '') => {
    const L = label ? label + ': ' : '';
    const check = (ok, m) => { if (!ok) throw new AssertionError(L + m); };
    const api = {
      toBe: (x) => check(Object.is(v, x), `expected ${show(x)}, got ${show(v)}`),
      toEqual: (x) => check(deepEq(v, x), `expected ${show(x)}, got ${show(v)}`),
      toBeTruthy: () => check(!!v, `expected something truthy, got ${show(v)}`),
      toBeFalsy: () => check(!v, `expected something falsy, got ${show(v)}`),
      toBeCloseTo: (x, tol = 1e-6) => check(Math.abs(v - x) <= tol, `expected ${x} ± ${tol}, got ${v}`),
      toBeGreaterThan: (x) => check(v > x, `expected more than ${x}, got ${v}`),
      toBeGreaterThanOrEqual: (x) => check(v >= x, `expected at least ${x}, got ${v}`),
      toBeLessThan: (x) => check(v < x, `expected less than ${x}, got ${v}`),
      toBeLessThanOrEqual: (x) => check(v <= x, `expected at most ${x}, got ${v}`),
      toContain: (x) => check(v != null && typeof v.includes === 'function' && v.includes(x), `expected ${show(v)} to contain ${show(x)}`),
      toMatch: (re) => check(re.test(String(v)), `expected ${show(v)} to match ${re}`),
      toHaveLength: (n) => check(v != null && v.length === n, `expected length ${n}, got ${v == null ? v : v.length}`),
    };
    api.not = {
      toBe: (x) => check(!Object.is(v, x), `expected anything but ${show(x)}`),
      toEqual: (x) => check(!deepEq(v, x), `expected anything but ${show(x)}`),
      toContain: (x) => check(!(v != null && typeof v.includes === 'function' && v.includes(x)), `expected ${show(v)} not to contain ${show(x)}`),
      toMatch: (re) => check(!re.test(String(v)), `expected ${show(v)} not to match ${re}`),
    };
    return api;
  };

  // ------------------------------------------------------------------ the app in a frame
  const APP_URL = '../index.html';
  let loads = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, timeout, what) {
    const t0 = performance.now();
    for (;;) {
      let v;
      try { v = fn(); } catch (e) { v = false; }
      if (v) return v;
      if (performance.now() - t0 > timeout) throw new AssertionError('timed out waiting for ' + what);
      await sleep(25);
    }
  }
  async function freshApp(host) {
    for (const f of host.querySelectorAll('iframe')) f.remove();   // removing (not navigating) skips "leave page?" prompts
    try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* storage off */ }
    const f = document.createElement('iframe');
    f.title = 'SynaptoSnap under test';
    host.append(f);
    const loaded = new Promise((res) => { f.onload = res; });
    f.src = APP_URL + '?test&n=' + (++loads);
    await Promise.race([loaded, sleep(30000).then(() => { throw new AssertionError('the app did not load within 30 s'); })]);
    await until(() => f.contentWindow.app && f.contentWindow.app.ui, 20000, 'the app to start');
    return f;
  }

  function makeCtx(f) {
    const win = f.contentWindow, doc = win.document, app = win.app;
    const errors = win.__testErrors || (win.__testErrors = []);
    const ctx = { win, doc, app, frame: f, saved: [], dialogs: [], allowed: [], confirmAnswer: true };
    // a timer for animation frames, so drawing goes on in a hidden or headless runner
    win.requestAnimationFrame = (fn) => win.setTimeout(() => fn(win.performance.now()), 16);
    win.cancelAnimationFrame = (id) => win.clearTimeout(id);
    app.raf = 0;
    if (app.requestRender) app.requestRender();
    const cerr = win.console.error.bind(win.console);
    win.console.error = (...a) => { errors.push('console.error: ' + a.map((x) => (x && x.message) || String(x)).join(' ')); cerr(...a); };
    win.confirm = (m) => { ctx.dialogs.push(['confirm', String(m)]); return ctx.confirmAnswer; };
    win.alert = (m) => { ctx.dialogs.push(['alert', String(m)]); };
    win.prompt = (m, d) => { ctx.dialogs.push(['prompt', String(m)]); return d == null ? '' : d; };
    // the browser's save dialog: a handle whose writes are kept in ctx.saved ({ name, blob })
    win.showSaveFilePicker = async (o = {}) => {
      const rec = { name: o.suggestedName || 'file', blob: null };
      return {
        kind: 'file', name: rec.name,
        async createWritable() { const parts = []; return { async write(b) { parts.push(b); }, async close() { rec.blob = new win.Blob(parts); ctx.saved.push(rec); }, async abort() {} }; },
        async getFile() { return new win.File([rec.blob || ''], rec.name); },
        async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; },
      };
    };
    win.showOpenFilePicker = async () => { throw new win.DOMException('no file dialogs in tests: use ctx.open()', 'AbortError'); };

    Object.assign(ctx, {
      expect: window.expect,
      sleep,
      /** Wait until fn() is truthy (returns its value). */
      until: (fn, o = {}) => until(fn, o.timeout || 15000, o.what || 'a condition'),
      /** A couple of drawn frames. */
      frames: async (n = 2) => { for (let i = 0; i < n; i++) await new Promise((r) => win.requestAnimationFrame(() => r())); await sleep(5); },
      /** Errors the app reported so far. */
      errors: () => errors.slice(),
      /** Errors matching re are expected in this test (they do not fail it). */
      allowErrors: (re) => { ctx.allowed.push(re); },
      skip: (why) => { throw new SkipError(why); },
      /** A measured value worth keeping with the result (shown under the test, and in the command-line log). */
      note: (msg) => { ctx.notes.push(String(msg)); },
      notes: [],
      toast: () => ((doc.getElementById('toast') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
      status: () => ((doc.getElementById('status') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
      /** Click a button (or any element) whose text or title matches re, inside root (default: the page). */
      button: (re, root = doc) => {
        const els = [...root.querySelectorAll('button, [role=button], .tool-ic, a')].filter((x) => x.offsetParent !== null && !x.disabled);
        const b = els.find((x) => re.test((x.textContent || '').trim())) || els.find((x) => re.test(x.getAttribute('aria-label') || '')) || els.find((x) => re.test(x.title || ''));
        if (!b) throw new AssertionError('no button matching ' + re);
        b.click();
        return b;
      },
      /** The open dialog: { title, text, buttons } (null when none is open). */
      modal: () => {
        const m = doc.getElementById('modal');
        if (!m || m.classList.contains('hidden')) return null;
        return { el: m, title: (m.querySelector('h2, h3, .title') || {}).textContent || '', text: m.innerText.replace(/\s+/g, ' ').trim(), buttons: [...m.querySelectorAll('button')].map((b) => b.textContent.trim()) };
      },
      modalClick: async (re) => {
        const m = await until(() => ctx.modal(), 5000, 'a dialog');
        const b = [...m.el.querySelectorAll('button')].find((x) => re.test(x.textContent.trim()));
        if (!b) throw new AssertionError(`no ${re} button in the dialog "${m.title}" (${m.buttons.join(', ')})`);
        b.click();
        await sleep(30);
      },
      /** A key press on the page (o: shiftKey, ctrlKey, altKey). */
      key: async (key, o = {}) => {
        const e = new win.KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, o));
        (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : doc.body).dispatchEvent(e);
        doc.body.dispatchEvent(new win.KeyboardEvent('keyup', Object.assign({ key, bubbles: true }, o)));
        await sleep(20);
      },
      /** Open a file through the app's own path (as from the Open button or a drop). */
      open: async (name, content) => {
        const file = content instanceof win.File ? content : new win.File([content], name);
        await app.openFiles([{ file }]);
        await sleep(30);
      },
      /** The text of a saved file (unzipped if it was gzipped). */
      savedText: async (i = -1) => {
        const rec = ctx.saved[i < 0 ? ctx.saved.length + i : i];
        if (!rec) throw new AssertionError('nothing was saved');
        const buf = new Uint8Array(await rec.blob.arrayBuffer());
        if (buf[0] === 0x1f && buf[1] === 0x8b) {
          const s = new win.Blob([buf]).stream().pipeThrough(new win.DecompressionStream('gzip'));
          return await new win.Response(s).text();
        }
        return new TextDecoder().decode(buf);
      },
      /** An SNT .traces file for this image from paths [{ name, pts: [[x,y,z] µm…], on: index of the path it starts on
       *  (0-based), idx: the point it starts at }]. */
      tracesXml: (paths) => {
        const s = app.spacing, d = app.dims;
        let xml = `<?xml version="1.0"?>\n<tracings>\n<samplespacing x="${s[0]}" y="${s[1]}" z="${s[2]}" units="µm"/>\n<imagesize width="${d[0]}" height="${d[1]}" depth="${d[2]}"/>\n`;
        paths.forEach((p, i) => {
          const rel = p.on != null ? `startson="${p.on + 1}" startsindex="${p.idx}"` : 'primary="true"';
          xml += `<path id="${i + 1}" name="${p.name}" ${rel}>\n` + p.pts.map((q) => `<point x="${Math.round(q[0] / s[0])}" y="${Math.round(q[1] / s[1])}" z="${Math.round(q[2] / s[2])}" xd="${q[0]}" yd="${q[1]}" zd="${q[2]}"/>`).join('\n') + '\n</path>\n';
        });
        return xml + '</tracings>\n';
      },
      /** Points about every 0.05 µm along the polyline V. */
      densify: (V, step = 0.05) => {
        const out = [];
        for (let i = 1; i < V.length; i++) {
          const a = V[i - 1], b = V[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / step));
          for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push(a.map((v, j) => v + (b[j] - v) * k / n));
        }
        return out;
      },
      // ---- demo data
      /** One of the app's demo volumes, made directly with a fixed seed: 'sparse' (4 short SCs), 'dense' (SIM-like), 'turing'. */
      demo: async (kind = 'sparse', o = {}) => {
        if (kind === 'sparse') win.makeSCDemo(app, o);
        else if (kind === 'dense') win.makeDenseSCDemo(app, Object.assign({ seed: 11 }, o));
        else if (kind === 'turing') win.makeDemoVolume(app, o);
        else throw new Error('no demo ' + kind);
        await until(() => app.dims && app.layers.length, 30000, 'the demo volume');
        await ctx.frames(3);
        return app.scTruth || null;
      },
      // ---- tracing by hand, with real pointer events on the XY slice view
      /** ✎ editing on, XY view, Analyze tab, the slice view fitted. */
      startTracing: async () => {
        app.setView('xy'); app.ui.showTab('analyze');
        app.traceStartManual();
        await sleep(100);
        win.dispatchEvent(new win.Event('resize'));
        await sleep(60);
        app.sliceViews.xy.fit();
        await ctx.frames();
      },
      /** A mouse click at µm point p in the XY view (o: shift, alt, ctrl, button; slice: first show the slice p lies
       *  in, as a user scrolls to where the chromosome is sharp). Clicks close together in space and time are spaced out
       *  so they do not make a double-click (the app finishes a trace on one). */
      click: async (p, o = {}) => {
        const v = app.sliceViews.xy, [sx, sy, sz] = app.spacing;
        if (o.slice) { app.setCursor([app.cursor[0], app.cursor[1], Math.round(p[2] / sz)]); await ctx.frames(1); }
        const [x, y] = v.toScreen(p[0] / sx + 0.5, p[1] / sy + 0.5), r = v.canvas.getBoundingClientRect();
        const now = performance.now();
        if (ctx._last && Math.hypot(ctx._last.x - x, ctx._last.y - y) < 14 && now - ctx._last.t < 560) await sleep(560 - (now - ctx._last.t));
        const init = { clientX: r.left + x, clientY: r.top + y, button: o.button || 0, buttons: o.button === 2 ? 2 : 1, pointerId: 1, bubbles: true, cancelable: true, shiftKey: !!o.shift, altKey: !!o.alt, ctrlKey: !!o.ctrl, pointerType: 'mouse', isPrimary: true };
        v.canvas.dispatchEvent(new win.PointerEvent('pointerdown', init));
        v.canvas.dispatchEvent(new win.PointerEvent('pointerup', Object.assign({}, init, { buttons: 0 })));
        ctx._last = { x, y, t: performance.now() };
        await sleep(25);
      },
      /** Length of a polyline (µm). */
      len: (P) => { let s = 0; for (let i = 1; i < P.length; i++) s += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]); return s; },
      /** The point at fraction f of the way along polyline P. */
      along: (P, f) => {
        const s = f * ctx.len(P); let acc = 0;
        for (let i = 1; i < P.length; i++) {
          const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]);
          if (acc + l >= s) { const q = l ? (s - acc) / l : 0; return P[i - 1].map((x, k) => x + (P[i][k] - x) * q); }
          acc += l;
        }
        return P[P.length - 1].slice();
      },
      /** Draw chromosome k (0: unassigned) by clicks at fractions fs along curve P, then finish it. */
      drawChromosome: async (k, P, fs) => {
        app.traceDigit(k, false, true);
        for (const f of fs) await ctx.click(ctx.along(P, f));
        app.traceFinish();
        await sleep(30);
      },
      /** Chromosome numbers that have segments, sorted, as "1,2". */
      chromosomes: () => [...new Set(Array.from(app.trace ? app.trace.edgeChrom : []).filter((k, i) => app.trace.edges[i]))].sort((a, b) => a - b).join(','),
      /** The end node of chromosome k's trace nearest fraction f of curve P. */
      endNear: (k, P, f) => {
        const t = app.trace, deg = new Map();
        t.edges.forEach((e, i) => { if (e && t.edgeChrom[i] === k) for (const n of [e.a, e.b]) deg.set(n, (deg.get(n) || 0) + 1); });
        const q = ctx.along(P, f), d = (n) => Math.hypot(...t.nodes[n].map((x, j) => x - q[j]));
        const ends = [...deg].filter(([, c]) => c === 1).map(([n]) => n);
        if (!ends.length) throw new AssertionError('chromosome ' + k + ' has no ends');
        return ends.reduce((b, n) => (d(n) < d(b) ? n : b));
      },
      /** Click near a trace node (an end or junction). */
      clickNode: async (n, o) => ctx.click(app.trace.nodes[n], o),
      /** Click chromosome k's row in the trace table (its lane number, inside a multivalent's row). */
      rowClick: async (k) => {
        app.ui.refreshTrace();
        const r = doc.querySelector(`.trace-table tr[data-label="${k}"] td.id`);
        let el = r;
        if (!el) {
          const g = [...doc.querySelectorAll('.trace-table tr.grouprow')].find((x) => (x.dataset.group || '').split(' ').includes(String(k)));
          el = g && [...g.querySelectorAll('.lanenum')].find((s) => s.textContent === String(k));
        }
        if (!el) throw new AssertionError('no table row for chromosome ' + k);
        el.click();
        await sleep(30);
      },
      /** The chromosome marked active (✎) in the table, as a string ('-' for none). */
      activeRow: () => {
        app.ui.refreshTrace();
        const lane = doc.querySelector('.trace-table .lanenum.act');
        if (lane) return lane.textContent;
        const r = doc.querySelector('.trace-table tr.act');
        return r ? (r.getAttribute('data-label') || 'none') : '-';
      },
    });
    return ctx;
  }

  // ------------------------------------------------------------------ running
  const params = new URLSearchParams(location.search);
  const AUTO = params.has('auto');
  const post = (path, body) => { if (location.protocol.startsWith('http')) fetch(path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }).catch(() => {}); };
  const withTimeout = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new AssertionError(`${what} took longer than ${Math.round(ms / 1000)} s`); })]);

  async function run(filter) {
    const host = document.getElementById('appHost'), list = document.getElementById('results');
    const res = [], t0 = performance.now();
    const quick = params.has('quick');
    document.body.classList.add('running');
    list.innerHTML = '';
    let n = 0;
    const total = suites.reduce((s, x) => s + x.tests.length, 0);
    for (const s of suites) {
      const sh = document.createElement('li'); sh.className = 'suite'; sh.textContent = s.name; list.append(sh);
      for (const t of s.tests) {
        n++;
        const full = s.name + ' › ' + t.name;
        const li = document.createElement('li');
        li.className = 'test running'; li.innerHTML = '<span class="st">…</span> <span class="nm"></span> <span class="ms"></span><pre class="err"></pre>';
        li.querySelector('.nm').textContent = t.name;
        list.append(li);
        li.scrollIntoView({ block: 'nearest' });
        if ((filter && !filter.test(full)) || (quick && t.o.slow)) { li.className = 'test skip'; li.querySelector('.st').textContent = '–'; res.push({ suite: s.name, name: t.name, status: 'skip', ms: 0, note: 'filtered out' }); continue; }
        document.getElementById('summary').textContent = `${n} / ${total} · ${full}`;
        const ts = performance.now();
        let status = 'pass', error = '';
        let ctx = null;
        try {
          const f = await freshApp(host);
          ctx = makeCtx(f);
          for (const b of s.beforeEach) await withTimeout(Promise.resolve(b(ctx)), 60000, 'beforeEach');
          await withTimeout(Promise.resolve(t.fn(ctx)), t.o.timeout || 60000, 'the test');
          await sleep(30);
          const errs = ctx.errors().filter((e) => !ctx.allowed.some((re) => re.test(e)));
          if (errs.length) throw new AssertionError('the app reported errors: ' + errs.join(' | '));
        } catch (e) {
          if (e instanceof SkipError) { status = 'skip'; error = e.message; }
          else {
            status = 'fail';
            error = e instanceof AssertionError ? e.message : (e && e.stack) || String(e);
            const errs = ctx ? ctx.errors().filter((x) => !ctx.allowed.some((re) => re.test(x))) : [];
            if (errs.length && !(e instanceof AssertionError && /reported errors/.test(e.message))) error += '\napp errors: ' + errs.join(' | ');
          }
        }
        const ms = Math.round(performance.now() - ts);
        li.className = 'test ' + status;
        li.querySelector('.st').textContent = status === 'pass' ? '✓' : status === 'fail' ? '✗' : '–';
        li.querySelector('.ms').textContent = ms >= 100 ? (ms / 1000).toFixed(1) + ' s' : '';
        const notes = ctx ? ctx.notes : [];
        li.querySelector('.err').textContent = error;
        if (notes.length) { const n = document.createElement('div'); n.className = 'note'; n.textContent = notes.join(' · '); li.append(n); }
        res.push({ suite: s.name, name: t.name, status, ms, error, notes });
        post('/__log', `${status === 'pass' ? 'ok  ' : status === 'fail' ? 'FAIL' : 'skip'} ${full} (${(ms / 1000).toFixed(1)} s)` + (notes.length ? '\n      ' + notes.join(' · ') : '') + (status !== 'pass' && error ? '\n      ' + error.split('\n').join('\n      ') : ''));
      }
    }
    for (const f of host.querySelectorAll('iframe')) f.remove();
    const out = {
      passed: res.filter((r) => r.status === 'pass').length, failed: res.filter((r) => r.status === 'fail').length,
      skipped: res.filter((r) => r.status === 'skip').length, seconds: Math.round((performance.now() - t0) / 100) / 10,
      userAgent: navigator.userAgent, results: res,
    };
    document.body.classList.remove('running');
    document.body.classList.toggle('failed', out.failed > 0);
    document.getElementById('summary').textContent = `${out.passed} passed · ${out.failed} failed · ${out.skipped} skipped · ${out.seconds} s`;
    window.__results = out;
    post('/__results', out);
    return out;
  }
  window.TestRunner = { run, suites };

  addEventListener('load', () => {
    const g = params.get('grep');
    const box = document.getElementById('grep');
    if (g) box.value = g;
    // the filter: words to look for in "Area › test name", several separated by |
    const go = () => run(box.value.trim() ? new RegExp(box.value.split('|').map((s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean).join('|'), 'i') : null);
    document.getElementById('runAll').addEventListener('click', () => { box.value = ''; go(); });
    document.getElementById('runSel').addEventListener('click', go);
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const total = suites.reduce((s, x) => s + x.tests.length, 0);
    document.getElementById('summary').textContent = `${total} tests in ${suites.length} areas`;
    if (AUTO || params.has('run')) go();
  });
})();

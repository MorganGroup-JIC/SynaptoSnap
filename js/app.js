/* SynaptoSnap — application core: state, worker, loading, layers, views, rendering loop. */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

class WorkerHost {
  constructor() { this.pending = new Map(); this.seq = 0; this._spawn(); }
  _spawn() {
    const src = [FzstdFactory, CZIFactory, ProcFactory, TracingFactory, WorkerMain].map((f) => f.toString()).join('\n') +
      '\nconst fzstd = FzstdFactory(); const CZI = CZIFactory(fzstd); const Proc = ProcFactory();' +
      '\nconst Tracing = TracingFactory(Proc); Object.assign(Proc.OPS, Tracing.OPS); WorkerMain();';
    this.url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    this.w = new Worker(this.url);
    this.w.onmessage = (e) => {
      const m = e.data, p = this.pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') { if (p.onProgress) p.onProgress(m.frac, m.msg); return; }
      this.pending.delete(m.id);
      if (m.type === 'done') p.resolve(m.result); else p.reject(new Error(m.message));
    };
    this.w.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error('Processing worker failed: ' + (e.message || 'out of memory?')));
      this.pending.clear();
    };
  }
  get busy() { return this.pending.size > 0; }
  call(cmd, args, transfer, onProgress) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject, onProgress });
      this.w.postMessage({ id, cmd, args }, transfer || []);
    });
  }
  cancel() {
    this.w.terminate();
    URL.revokeObjectURL(this.url);
    for (const p of this.pending.values()) { const e = new Error('Cancelled'); e.cancelled = true; p.reject(e); }
    this.pending.clear();
    this._spawn();
  }
}

const dtypeOf = (a) => (a instanceof Uint8Array ? 'uint8' : a instanceof Uint16Array ? 'uint16' : a instanceof Uint32Array ? 'uint32' : 'float32');
const fmtNum = (v) => {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e6)) return v.toExponential(2);
  if (Number.isInteger(v)) return String(v);
  return a >= 100 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toPrecision(3);
};
const fmtBytes = (b) => (b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : (b / 1e3).toFixed(0) + ' kB');

class App {
  constructor() {
    this.proc = ProcFactory();
    this.tracer = TracingFactory(this.proc);
    Object.assign(this.proc.OPS, this.tracer.OPS);
    this.czi = CZIFactory(FzstdFactory());
    this.worker = new WorkerHost();
    this.layers = [];
    this.selectedId = null;
    this.nextId = 1;
    this.dims = null;
    this.spacing = [1, 1, 1];
    this.meta = { scaling: {}, channels: [], info: {} };
    this.cursor = [0, 0, 0];
    this.displayVersion = 0;
    this.selectedLabel = 0;
    this.points = null;
    this.table = null;
    this.view = '3d';
    this.tool = null;
    this.profileLine = null;
    this.showCrosshair = true;
    this.showScaleBar = true;
    this.bgColor = '#000000';
    this.history = [];
    this.preview = null;
    this.rs = {
      mode: 'mip', quality: 1, density: 1, attenuation: 2, ortho: true, showBox: true, showAxes: true, showScale: true,
      budget: 'auto', box: [0, 0, 0, 1, 1, 1], plane: { on: false, axis: 'z', pos: 0.5, flip: false }, autoRotate: false, rotSpeed: 24,
    };
    this.renderer = null;
    this.gpuCap = 0;          // voxels per 3D texture the graphics chip turned out to hold (0: no limit found yet)
    this.glLost = false;      // the graphics chip reset the 3D view's context (gpuLost / gpuRestored)
    this.gpuWarnBytes = 1e9;  // a 3D resolution needing more graphics memory than this asks first (Render tab)
    try {
      this.renderer = new VolumeRenderer($('#gl'), $('#overlay'));
      $('#gl').addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gpuLost(); });   // preventDefault: it may come back
      $('#gl').addEventListener('webglcontextrestored', () => this.gpuRestored());
    } catch (e) {
      $('#v3d').insertAdjacentHTML('beforeend', `<div class="gl-error">${e.message}</div>`);
    }
    this.sliceViews = {
      xy: new SliceView(this, $('#vxy'), 'xy'),
      xz: new SliceView(this, $('#vxz'), 'xz'),
      yz: new SliceView(this, $('#vyz'), 'yz'),
    };
    new ResizeObserver(() => this.resize3D()).observe($('#v3d'));
    this.ui = new UI(this);
    this._events3D();
    this._globalEvents();
    this.setView('3d');
    this.status('Open a .czi file (button, drag & drop, or Ctrl+O) — or load the demo volume.');
  }

  // ------------------------------------------------------------- status
  status(msg) { $('#statusMsg').textContent = msg; }
  toast(msg, kind) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'show ' + (kind || '');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.className = ''; }, kind === 'error' ? 7000 : 3500);
  }
  error(msg) { this.toast(msg, 'error'); this.status('⚠ ' + msg); console.error(msg); }
  busy(on, msg) {
    document.body.classList.toggle('busy', !!on);
    $('#prog').style.visibility = on ? 'visible' : 'hidden';
    $('#btnCancel').style.display = on ? '' : 'none';
    $('#progBar').style.width = '0%';
    if (msg) this.status(msg);
  }
  progress(f, msg) {
    $('#progBar').style.width = Math.round(f * 100) + '%';
    if (msg) this.status(msg + ' — ' + Math.round(f * 100) + '%');
  }
  async task(msg, fn) {
    if (this.worker.busy || this.taskRunning) { this.toast('Another operation is still running'); return null; }
    this.busy(true, msg);
    this.taskRunning = true;
    const t0 = performance.now();
    try {
      const r = await fn((f, m) => this.progress(f, m || msg));
      this.lastTaskTime = (performance.now() - t0) / 1000;
      return r;
    } catch (e) {
      if (e.cancelled) this.status('Cancelled.');
      else this.error(e.message || String(e));
      return null;
    } finally { this.taskRunning = false; this.busy(false); }
  }

  /** Background workers that decode planes of a file in parallel (one fewer than the CPU cores, at most 8). */
  decodePool() {
    const n = Math.max(0, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
    this.pool = this.pool || [];
    while (this.pool.length < n) this.pool.push(new WorkerHost());
    return this.pool;
  }
  /**
   * Decode the selected part of the open CZI with the decoding pool: each worker reads and decodes whole planes
   * straight from the file, and also returns each plane's min/max, a box-averaged copy for the 3D texture (when
   * that is reduced) and, at the end, its share of the max projection. So nothing has to pass over the whole
   * volume again on the main thread. Same result as the single-worker 'czi.load'.
   */
  async loadPlanes(file, sel, progress) {
    const plan = await this.worker.call('czi.plan', { sel });
    const pool = plan.planes.length > 1 ? this.decodePool() : [];
    if (pool.length < 2) return this.worker.call('czi.load', { sel }, [], progress);
    const { W, H, D } = plan, P = W * H;
    const fxy = this.renderer ? this.renderer.textureFactors(this.gpuBudget(), [W, H, D])[0] : 1;
    const TP = Math.ceil(W / fxy) * Math.ceil(H / fxy);
    const make = (dtype, n) => new ({ uint8: Uint8Array, uint16: Uint16Array }[dtype] || Float32Array)(n);
    const out = new Map(plan.chans.map((ch) => [ch.c, {
      ch, data: Array.from({ length: ch.comps }, () => make(ch.dtype, P * D)), lo: [], hi: [],
      disp: fxy > 1 ? Array.from({ length: ch.comps }, () => make(ch.dtype, TP * D)) : null,
    }]));
    const head = Object.assign({}, plan, { planes: null });
    await Promise.all(pool.map((w) => w.call('czi.attach', { file, plan: head })));
    const queue = plan.planes.slice();
    let done = 0;
    const run = async (w) => {
      for (let pl = queue.shift(); pl; pl = queue.shift()) {
        const r = await w.call('czi.plane', { plane: pl, fxy }), o = out.get(r.c);
        r.data.forEach((a, k) => {
          o.data[k].set(a, r.zi * P);
          o.lo[k] = Math.min(o.lo[k] ?? Infinity, r.min[k]); o.hi[k] = Math.max(o.hi[k] ?? -Infinity, r.max[k]);
          if (r.disp) o.disp[k].set(r.disp[k], r.zi * TP);
        });
        done++;
        progress(done / plan.planes.length, 'Decoding planes ' + done + '/' + plan.planes.length);
      }
    };
    await Promise.all(pool.map(run));
    const mips = new Map(), hists = new Map();
    for (const parts of await Promise.all(pool.map((w) => w.call('czi.mips', {})))) {
      for (const { key, m, h } of parts) {
        const cur = mips.get(key);
        if (!cur) mips.set(key, m); else for (let i = 0; i < P; i++) if (m[i] > cur[i]) cur[i] = m[i];
        if (h) { const hc = hists.get(key); if (!hc) hists.set(key, h); else for (let i = 0; i < h.length; i++) hc[i] += h[i]; }
      }
    }
    const channels = [];
    for (const { ch, data, lo, hi, disp } of out.values()) {
      data.forEach((a, k) => channels.push({
        c: ch.c, comp: ch.comps > 1 ? ['B', 'G', 'R'][k] : null, comps: ch.comps, dtype: ch.dtype, data: a, pixelType: ch.ptName,
        range: isFinite(lo[k]) ? [lo[k], hi[k]] : [0, 0], mip: mips.get(ch.c + ':' + k) || null, tex: disp ? { fxy, data: disp[k] } : null,
        counts: hists.get(ch.c + ':' + k) || null,
      }));
    }
    const order = (c) => (c === 'R' ? 0 : c === 'G' ? 1 : c === 'B' ? 2 : 0);
    channels.sort((a, q) => (a.c - q.c) || (order(a.comp) - order(q.comp)));
    return { width: W, height: H, depth: D, zValues: plan.zValues, bin: plan.bin, channels, origin: { x: plan.x0, y: plan.y0 } };
  }

  // ------------------------------------------------------------- loading
  /**
   * Open button / Ctrl+O. In Chrome and Edge the browser's own file dialog gives a handle on each file, so an opened
   * .traces or .regions file can later be saved back to (Save). Several files can be picked at once: an image with its
   * regions file and traces (openFiles). Elsewhere: the ordinary file input.
   */
  async pickFile() {
    if (!window.showOpenFilePicker) return $('#fileInput').click();
    let hs;
    try {
      hs = await window.showOpenFilePicker({ multiple: true, types: [{ description: 'CZI images, SNT traces, SynaptoSnap regions', accept: { 'application/octet-stream': ['.czi', '.traces', '.regions'] } }] });
    } catch (e) { if (e.name !== 'AbortError') $('#fileInput').click(); return; }
    this.openFiles(await Promise.all(hs.map(async (h) => ({ file: await h.getFile(), handle: h }))));
  }
  /**
   * Several files at once (a drop, or Open… with several picked), items [{ file, handle }]: the image first, then its
   * regions file (nuclei and notes, nuclei.js), then the traces, each to the nucleus it lies in. So an image comes in
   * with everything that goes with it in one go. A single file opens as openFile does.
   */
  async openFiles(items) {
    items = (items || []).filter((x) => x && x.file);
    if (items.length <= 1) return items.length ? this.openFile(items[0].file, items[0].handle) : undefined;
    const of = (re) => items.filter((x) => re.test(x.file.name));
    const czi = of(/\.czi$/i), reg = of(/(\.regions|_regions\.json)$/i), tr = of(/\.traces$/i);
    const left = items.filter((x) => !czi.includes(x) && !reg.includes(x) && !tr.includes(x)).map((x) => x.file.name);
    const notes = [];
    if (czi.length > 1) notes.push(`opened ${czi[0].file.name}, not ${czi.slice(1).map((x) => x.file.name).join(', ')} (one image at a time)`);
    if (reg.length > 1) notes.push(`used ${reg[0].file.name}, not ${reg.slice(1).map((x) => x.file.name).join(', ')} (one regions file per image)`);
    if (left.length) notes.push(`left out ${left.join(', ')}`);
    if (czi.length) {
      const v0 = this.vol;
      await this.openFile(czi[0].file, czi[0].handle);
      if (this.vol === v0) return;   // not opened (cancelled, or it failed): the rest belong to it
    }
    if (!this.dims) return this.toast('Open the image first (drop it in with its regions and traces)');
    if (reg.length && this.nucImportFile) await this.nucImportFile(reg[0].file, reg[0].handle);
    if (tr.length) {
      if (this.nucOpenTraces && (tr.length > 1 || (this._nuc && this._nuc.list.length))) await this.nucOpenTraces(tr);
      else await this.openTracesFile(tr[0].file, tr[0].handle);
    }
    if (notes.length) this.toast('Opened together: ' + notes.join('; ') + '.', 'warn');
  }
  /**
   * A .traces file (Open, a drop, Import): with nuclei regions (Analyze › Nuclei), to the nucleus it lies in, whichever
   * is selected; without, it becomes the trace, unless it lies apart from the trace shown (another nucleus): then each
   * gets a region of its own.
   */
  async openTracesFile(file, handle = null) {
    if (this.nucOpenTraces && this._nuc && this._nuc.list.length) return this.nucOpenTraces([{ file, handle }]);
    const apart = this.nucOpenApart ? await this.nucOpenApart(file, handle) : null;
    if (apart === true) return;
    return this.importTraces(file, handle, apart ? { parsed: apart.info, trace: apart.R } : {});
  }
  async openFile(file, handle = null) {
    if (!file) return;
    if (/\.traces$/i.test(file.name)) return this.openTracesFile(file, handle);
    if (/(\.regions|_regions\.json)$/i.test(file.name)) return this.nucImportFile ? this.nucImportFile(file, handle) : null;   // nuclei regions (nuclei.js)
    this.decodePool();   // start the decoding workers now: they get ready while the header is read and the dialog is open
    const r = await this.task('Reading ' + file.name + '…', async () => {
      const info = await this.worker.call('czi.open', { file });
      return info;
    });
    if (!r) return;
    const meta = this.czi.parseMetadata(r.xml);
    const sel = await this.ui.loadDialog(r.summary, meta, file);
    if (!sel) { this.status('Loading cancelled.'); return; }
    // the loading animation over the views follows the decoding (loader.js)
    const anim = window.LoadAnim;
    if (anim) anim.show(file.name);
    const res = await this.task('Decoding image data…', (p) => this.loadPlanes(file, sel, (f, m) => { p(f, m); if (anim) anim.progress(f, m); }));
    if (!res) { if (anim) anim.hide(true); return; }
    try { await this.showLoaded(file, handle, r, meta, sel, res); } finally { if (anim) anim.hide(); }
  }
  /** The rest of openFile, once the planes are decoded: the volume, its layers and views. */
  async showLoaded(file, handle, r, meta, sel, res) {
    // big stacks take a moment to go to the GPU: say so before the window is busy with it
    this.status('Preparing the views…');
    if (window.LoadAnim) window.LoadAnim.progress(1, 'Preparing the views…');
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const sc = meta.scaling;
    let sx = sc.x, sy = sc.y || sc.x, sz = sc.z;
    const noScale = !sx;
    if (!sx) { sx = sy = 1; }
    if (!sz) sz = sx;
    sx *= res.bin; sy *= res.bin;
    const comps = { R: '#ff0000', G: '#00ff00', B: '#0000ff' };
    const chans = res.channels.map((ch, k) => {
      const mc = meta.channels[ch.c] || meta.channels[k] || {};
      return {
        data: ch.data, dtype: ch.dtype, range: ch.range, mip: ch.mip, tex: ch.tex, counts: ch.counts,
        name: (mc.name || ('Channel ' + (ch.c + 1))) + (ch.comp ? ' ' + ch.comp : ''),
        color: ch.comp ? comps[ch.comp] : mc.color,
        source: { c: ch.c, comp: ch.comp, meta: mc },
      };
    });
    const parts = [];
    if (r.summary.dims.S && r.summary.dims.S.length > 1) parts.push('scene ' + sel.scene);
    if (r.summary.dims.T && r.summary.dims.T.length > 1) parts.push('t ' + sel.t);
    this.setVolume({
      name: file.name.replace(/\.czi$/i, '') + (parts.length ? ' (' + parts.join(', ') + ')' : ''),
      fileName: file.name, fileHandle: handle, dims: [res.width, res.height, res.depth], spacing: [sx, sy, sz],
      meta, xml: r.xml, summary: r.summary, channels: chans, bin: res.bin, selection: sel,
    });
    this.status(`Loaded ${file.name}: ${res.width}×${res.height}×${res.depth}, ${chans.length} channel(s) in ${this.lastTaskTime.toFixed(1)} s` + (noScale ? ' — no voxel size in metadata, assuming 1 µm (edit under File info).' : ''));
    if (noScale) this.toast('No voxel size found in the metadata — set it under File info.', 'warn');
  }

  setVolume(v) {
    if (this.renderer) this.renderer.clear();
    this.layers = [];
    this.selectedId = null;
    this.points = null;
    this.table = null;
    this.trace = null;
    if (this.tool === 'trace') this.tool = null;
    if (this.ui.traceProjAuto) { this.ui.traceProjAuto = false; this.projectXY = false; if (this.view !== 'ortho') $('#projXY').checked = false; } // Edit mode's max projection
    this.selectedLabel = 0;
    this.profileLine = null;
    this.history = [];
    this.vol = v;
    this.meta = v.meta || { scaling: {}, channels: [], info: {} };
    this.dims = v.dims.slice();
    this.spacing = v.spacing.slice();
    this.rs.box = [0, 0, 0, 1, 1, 1];
    this.rs.plane.on = false;
    if (this.renderer) { this.renderer.setGeometry(this.dims, this.spacing); this.resetCamera(); }
    this.cursor = this.dims.map((d) => Math.floor(d / 2));
    const single = v.channels.length === 1;
    for (let i = v.channels.length - 1; i >= 0; i--) {
      const ch = v.channels[i];
      this.addLayer({
        name: ch.name, kind: 'intensity', data: ch.data, dtype: ch.dtype, source: ch.source, range: ch.range, mip: ch.mip, texPlanes: ch.tex, counts: ch.counts,
        // opened channels stretch from the histogram's peak (the background) to the maximum (Peak–max); derived
        // layers get the percentile auto-contrast
        disp: { color: ch.color || Colormaps.DEFAULT_COLORS[i % Colormaps.DEFAULT_COLORS.length], cmap: single && !ch.color ? 'gray' : 'custom', fit: 'peak' },
        history: ['Loaded from ' + (v.fileName || v.name)], silent: true,
      });
    }
    this.selectedId = this.layers.length ? this.layers[0].id : null;
    document.body.classList.add('has-data');
    $('#fileLabel').textContent = v.name; $('#fileLabel').title = v.name;
    document.title = v.name + ' — SynaptoSnap';
    Object.values(this.sliceViews).forEach((s) => { s.zoom = 0; s.offKey = ''; });
    this.layoutViews();
    this.layersChanged();
    this.ui.volumeChanged();
    this.log('Opened ' + (v.fileName || v.name) + ` (${this.dims.join('×')}, voxel ${this.spacing.map((s) => s.toPrecision(3)).join('×')} µm)`);
  }

  setSpacing(sp) {
    const f = sp.map((s, i) => s / this.spacing[i]);
    this.spacing = sp.slice();
    if (f.some((x) => Math.abs(x - 1) > 1e-9)) this.rescaleUm(f);
    if (this.renderer) this.renderer.setGeometry(this.dims, this.spacing);
    Object.values(this.sliceViews).forEach((s) => { s.zoom = 0; });
    this.layoutViews();
    this.ui.volumeChanged();
    this.requestRender();
  }
  /**
   * A new voxel size (f: new / old, per axis): what is kept in µm is scaled so it stays on the same voxels of the image.
   * Without this the trace kept its old µm positions: it no longer lay on the chromosomes, and after a change in Z it
   * was on other slices, so it seemed to disappear (reported 2026-12-17). Spots and regions are kept in voxels and need
   * nothing. nuclei.js adds the nuclei's other traces and the notes placed in the image.
   */
  rescaleUm(f) {
    if (this.traceRescale && this.trace) this.traceRescale(this.trace, f);
    if (this.traceDropRef) this.traceRef = this.traceDropRef(this.traceRef);
    this._pathCaches = null;   // the path search's costs were in µm of the old voxel size
  }

  // ------------------------------------------------------------- layers
  computeHist(L) {
    const a = L.data, n = a.length, [lo, hi] = L.range;
    const NB = 1024, h = new Float64Array(NB);
    const span = hi - lo || 1, sc = NB / span;
    if (L._counts && L._countsSrc === a) {
      // exact counts per value from the loader (8/16-bit channels): no pass over the data
      const c = L._counts;
      let total = 0;
      for (let r = Math.max(0, Math.ceil(lo)); r <= Math.min(c.length - 1, hi); r++) {
        if (!c[r]) continue;
        let b = ((r - lo) * sc) | 0;
        if (b >= NB) b = NB - 1; else if (b < 0) b = 0;
        h[b] += c[r]; total += c[r];
      }
      return { h, lo, hi, bw: span / NB, total };
    }
    const step = Math.max(1, Math.floor(n / 8e6));
    for (let i = 0; i < n; i += step) {
      let b = ((a[i] - lo) * sc) | 0;
      if (b >= NB) b = NB - 1; else if (b < 0) b = 0;
      h[b]++;
    }
    return { h, lo, hi, bw: span / NB, total: Math.ceil(n / step) };
  }
  layerPct(L, p) {
    const H = L.hist, target = H.total * p / 100;
    let c = 0;
    for (let i = 0; i < H.h.length; i++) { c += H.h[i]; if (c >= target) return H.lo + (i + 0.5) * H.bw; }
    return H.hi;
  }
  /**
   * The histogram's peak (the most common value, i.e. the background level): the centre of its fullest bin. The first
   * and last bins are left out when anything else is there, since clipping (to 0 after SIM reconstruction, or at
   * saturation) can pile values up at either end.
   */
  layerPeak(L) {
    const H = L.hist, n = H.h.length;
    let a = 0, b = n - 1;
    for (let i = 1; i < n - 1; i++) if (H.h[i]) { a = 1; b = n - 2; break; }
    let best = a;
    for (let i = a; i <= b; i++) if (H.h[i] > H.h[best]) best = i;
    return H.lo + (best + 0.5) * H.bw;
  }

  addLayer(o) {
    const data = o.data;
    const L = {
      id: this.nextId++, name: o.name || 'Layer', kind: o.kind || 'intensity', data, dtype: o.dtype || dtypeOf(data),
      range: o.range || this.proc.minmax(data), history: o.history || [], source: o.source || null, version: 0,
    };
    if (L.kind === 'mask') L.range = [0, 1];
    if (o.counts) { L._counts = o.counts; L._countsSrc = data; }
    L.hist = this.computeHist(L);
    L.pct = (p) => this.layerPct(L, p);
    L.peak = () => this.layerPeak(L);
    const given = o.disp || {};
    if (L.kind === 'intensity') {
      // fit: 'peak' (histogram peak to the maximum), 'minmax' (the full data range), else percentiles (Auto)
      let lo = given.fit === 'peak' ? L.peak() : given.fit === 'minmax' ? L.range[0] : L.pct(0.05);
      let hi = given.fit === 'peak' || given.fit === 'minmax' ? L.range[1] : L.pct(99.95);
      if (!(hi > lo)) { lo = L.range[0]; hi = L.range[1]; }
      if (!(hi > lo)) hi = lo + 1;
      L.disp = {
        visible: given.visible !== false, cmap: given.cmap || 'custom', color: given.color || this.nextColor(), lo, hi,
        gamma: 1, opacity: 1, iso: lo + 0.35 * (hi - lo),
      };
    } else if (L.kind === 'mask') {
      const maskColors = ['#ff5a5a', '#ffd166', '#5ec8f0', '#c792ea', '#7bd88f'];
      L.disp = { visible: true, cmap: 'custom', color: given.color || maskColors[this.layers.filter((q) => q.kind === 'mask').length % maskColors.length], lo: 0, hi: 1, gamma: 1, opacity: 0.55, iso: 0.5 };
    } else {
      L.disp = { visible: given.visible !== false, opacity: 0.75, outline: false, onlySelected: false, lo: 0, hi: L.range[1], gamma: 1 };
      // only one labels layer is shown in 3D: hide older ones
      this.layers.forEach((q) => { if (q.kind === 'labels') q.disp.visible = false; });
    }
    this.layers.unshift(L);
    // made while loading (App.loadPlanes): the max projection along Z, and the box-averaged planes for the 3D texture
    if (o.mip && L.kind === 'intensity') { L._proj = o.mip; L._projSrc = data; L._projKey = '0|' + this.dims[2]; }
    if (o.texPlanes) L.texPlanes = o.texPlanes;
    this.upload(L);
    delete L.texPlanes;
    if (!o.silent) { this.selectedId = L.id; this.layersChanged(); }
    return L;
  }
  nextColor() {
    const used = new Set(this.layers.map((l) => l.disp && l.disp.color));
    return Colormaps.DEFAULT_COLORS.find((c) => !used.has(c)) || Colormaps.DEFAULT_COLORS[this.layers.length % Colormaps.DEFAULT_COLORS.length];
  }
  /** Voxels per 3D texture for a 3D resolution setting (Render tab). */
  budgetVoxels(b = this.rs.budget) { return { auto: 96e6, full: 4e9, fast: 12e6 }[b] || 96e6; }
  /** The setting's voxels, but no more than the graphics chip turned out to hold. */
  gpuBudget() { return Math.min(this.budgetVoxels(), this.gpuCap || Infinity); }
  /** Graphics memory all layers' 3D textures would take at a 3D resolution setting, in bytes. */
  gpuBytes(b = this.rs.budget) { const r = this.renderer; return r && this.dims ? this.layers.reduce((s, L) => s + r.textureBytes(L, this.budgetVoxels(b)), 0) : 0; }
  upload(L) {
    if (!this.renderer || this.glLost) return;
    try { L.gpu = this.renderer.uploadLayer(L, this.gpuBudget()); }
    catch (e) {
      if (e.lost) return;                          // the context went: gpuLost / gpuRestored take over
      if (e.gpuFull) return this.reuploadAll(e);   // the graphics chip is full: all layers again, smaller
      this.error('GPU upload failed for ' + L.name + ': ' + e.message);
    }
  }
  /**
   * Upload every layer's 3D texture again (the 3D resolution changed, or the graphics context came back). When the
   * graphics chip cannot hold them all (failed: the error of an upload that did not fit), the textures are freed and
   * all made again with half the voxels of the one that failed, until they fit; gpuCap keeps that limit.
   */
  reuploadAll(failed = null) {
    const r = this.renderer;
    if (!r || this.glLost) return;
    const want = this.dims ? r.textureFactors(this.budgetVoxels()) : null;
    let shrunk = !!failed;
    for (let tries = 0; ; tries++) {
      if (failed) {
        this.gpuCap = Math.floor(failed.voxels / 2);
        console.warn('3D texture did not fit:', failed.message, '→ trying ≤', this.gpuCap, 'voxels');
      }
      r.clear();
      this.layers.forEach((L) => { L.gpu = null; });
      if (failed && (this.gpuCap < 1e5 || tries > 12)) {
        this.error('The graphics chip has no room for the 3D view (' + failed.message + '). Slice views, tracing and measurements still work.');
        break;
      }
      failed = null;
      let lost = false;
      for (const L of this.layers) {
        try { L.gpu = r.uploadLayer(L, this.gpuBudget()); }
        catch (e) {
          if (e.lost) { lost = true; break; }      // the context went: gpuLost / gpuRestored take over
          if (e.gpuFull) { failed = e; shrunk = true; break; }
          this.error('GPU upload failed for ' + L.name + ': ' + e.message);
        }
      }
      if (lost) return;
      if (!failed) break;
    }
    const L = this.layers.find((q) => q.gpu);
    if (shrunk && L && want) {
      const [W, H, D] = this.dims, d = (f) => [Math.ceil(W / f[0]), Math.ceil(H / f[0]), Math.ceil(D / f[1])].join('×');
      this.toast(`The graphics chip ran out of memory for the 3D view at ${d(want)}, so it shows ${L.gpu.dims.join('×')}. Slice views, tracing and measurements still use every voxel.`, 'warn');
    }
    if (this.ui.refreshRenderInfo) this.ui.refreshRenderInfo();
    this.requestRender('3d');
  }
  /**
   * The graphics chip reset the 3D view's WebGL context: it ran out of memory, or a frame took it too long (Windows
   * resets a graphics chip after about 2 s). Every texture is gone. The 3D resolution goes one step down, and the
   * view waits for the context to come back (gpuRestored). Slice views are drawn without WebGL and keep working.
   */
  gpuLost() {
    if (this.glLost) return;
    this.glLost = true;
    const to = { full: 'auto', auto: 'fast' }[this.rs.budget];
    if (to) { this.rs.budget = to; this.gpuCap = 0; if (this.ui.syncBudget) this.ui.syncBudget(); }
    this.layers.forEach((L) => { L.gpu = null; });
    const name = { auto: 'Auto', fast: 'Fast' }[this.rs.budget] || this.rs.budget;
    $('#glLost') && $('#glLost').remove();
    $('#v3d').append(h('div', { id: 'glLost', class: 'gl-error' },
      h('div', null, h('b', null, 'The 3D view stopped: the graphics chip reset.'),
        h('p', null, 'Most often it ran out of memory. The 3D view restarts by itself' + (to ? ` with 3D resolution ${name} (Render tab)` : '') + '.'),
        h('p', null, 'Slice views, tracing and saving still work. If the 3D view does not come back, save your traces and reload (Ctrl+R).'))));
    this.error('The graphics chip reset the 3D view' + (to ? `; 3D resolution is now ${name}` : ''));
  }
  /** The WebGL context is back (empty): a new renderer on the same canvas, with the same camera, and every layer again. */
  gpuRestored() {
    const old = this.renderer;
    let r;
    try { r = new VolumeRenderer($('#gl'), $('#overlay')); }
    catch (e) { this.error('The 3D view could not restart (' + e.message + '). Save your traces and reload (Ctrl+R).'); return; }
    r.camera = old.camera; r.ortho = old.ortho;
    if (this.dims) r.setGeometry(this.dims, this.spacing);
    this.renderer = r;
    this.glLost = false;
    $('#glLost') && $('#glLost').remove();
    this.reuploadAll();
    this.status('The 3D view restarted.');
  }
  layer(id) { return this.layers.find((l) => l.id === id) || null; }
  get selected() { return this.layer(this.selectedId); }
  removeLayer(id) {
    const i = this.layers.findIndex((l) => l.id === id);
    if (i < 0) return;
    if (this.renderer) this.renderer.deleteLayer(id);
    this.layers.splice(i, 1);
    if (this.selectedId === id) this.selectedId = this.layers.length ? this.layers[Math.min(i, this.layers.length - 1)].id : null;
    this.layersChanged();
  }
  moveLayer(id, dir) {
    const i = this.layers.findIndex((l) => l.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= this.layers.length) return;
    [this.layers[i], this.layers[j]] = [this.layers[j], this.layers[i]];
    this.layersChanged();
  }
  layersChanged() {
    this.displayVersion++;
    this.ui.refreshLayers();
    this.ui.refreshMemory();
    this.requestRender();
  }
  displayChanged(L, opts = {}) {
    if (L) L.version++;
    this.displayVersion++;
    if (!opts.skipList) this.ui.refreshLayerRow(L);
    this.requestRender();
  }

  // ------------------------------------------------------------- views
  setView(v) {
    this.view = v;
    document.body.dataset.view = v;
    $$('#viewSeg button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    // the Max projection box beside the view buttons shows this view's setting (Slice and Ortho each have their own)
    const pb = $('#projXY');
    if (pb) pb.checked = v === 'ortho' ? !!this.projectOrtho : !!this.projectXY;
    this.layoutViews();
    this.requestRender();
  }
  layoutViews() {
    this.orthoSplit();
    // reading clientWidth forces layout, so the new sizes are available immediately
    Object.values(this.sliceViews).forEach((s) => { s.zoom = 0; s.resize(); });
    this.resize3D();
  }
  /** Ortho: pane sizes in proportion to what the panes show (the clipping box, or the whole stack). A split
   *  dragged by hand (js/layout.js) overrides this. */
  orthoSplit() {
    const g = $('#views');
    if (this.view === 'ortho' && this.dims) {
      const r = this.roiBox(), whole = r.full || r.w < 1 || r.h < 1 || r.d < 1;
      const [W, H, D] = whole ? this.dims : [r.w, r.h, r.d], [sx, sy, sz] = this.spacing;
      const a = W * sx, b = Math.max(D * sz, 1e-9), c = H * sy;
      const clamp = (f) => Math.min(0.72, Math.max(0.28, f));
      const fc = clamp(a / (a + b)), fr = clamp(c / (c + b));
      g.style.gridTemplateColumns = `${fc}fr ${1 - fc}fr`;
      g.style.gridTemplateRows = `${fr}fr ${1 - fr}fr`;
    } else { g.style.gridTemplateColumns = ''; g.style.gridTemplateRows = ''; }
  }
  resize3D() {
    if (!this.renderer) return;
    // The volume is ray-marched at up to 1.5 pixels per CSS pixel: on Retina / 2× screens that is 44 % less GPU
    // work than full density, and a soft volume image looks the same. Lines and text (overlay) stay at full density.
    const host = $('#v3d'), dpr = Math.min(window.devicePixelRatio || 1, 2), dprGL = Math.min(dpr, 1.5);
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    const gl = $('#gl'), ov = $('#overlay');
    gl.width = Math.round(w * dprGL); gl.height = Math.round(h * dprGL);
    ov.width = Math.round(w * dpr); ov.height = Math.round(h * dpr);
    this.requestRender('3d');
  }
  show3D() { return this.view === '3d' || this.view === 'ortho'; }

  requestRender(what = 'all') {
    if (what === 'all' || what === '3d') this.dirty3D = true;
    if (what === 'all' || what === '2d') this.dirty2D = true;
    if (!this.raf) this.raf = requestAnimationFrame((t) => this._frame(t));
  }
  _frame(t) {
    this.raf = 0;
    if (this.rs.autoRotate && this.show3D() && this.renderer && this.dims) {
      const dt = this.lastT ? Math.min(0.1, (t - this.lastT) / 1000) : 0;
      this.renderer.camera.rotate(dt * this.rs.rotSpeed * Math.PI / 180, 0);
      this.dirty3D = true;
      this.lastT = t;
      this.raf = requestAnimationFrame((tt) => this._frame(tt));
    } else this.lastT = 0;
    if (this.dirty3D && this.show3D()) { this.dirty3D = false; this.draw3D(); }
    if (this.dirty2D) {
      this.dirty2D = false;
      if (this.view === 'xy') this.sliceViews.xy.draw();
      if (this.view === 'ortho') Object.values(this.sliceViews).forEach((s) => s.draw());
      this.ui.syncZSlider();
    }
  }
  planeUniform() {
    const p = this.rs.plane;
    if (!p.on) return { on: false };
    if (p.axis === 'view') {
      const R = this.renderer.camera.R, ext = this.renderer.extent;
      const nw = R[2].map((v) => -v), n = nw.map((v, k) => v * ext[k]);
      const d = (p.pos - 0.5) * 1.8 * (p.flip ? -1 : 1);
      const sgn = p.flip ? -1 : 1;
      const nt = n.map((v) => v * sgn);
      return { on: true, normal: nt, offset: -(nt[0] * 0.5 + nt[1] * 0.5 + nt[2] * 0.5) - d * sgn };
    }
    const k = { x: 0, y: 1, z: 2 }[p.axis];
    const n = [0, 0, 0];
    n[k] = p.flip ? -1 : 1;
    return { on: true, normal: n, offset: p.flip ? p.pos : -p.pos };
  }
  render3DState(interactive) {
    const vis = this.layers.filter((L) => L.disp.visible && (L.kind === 'intensity' || L.kind === 'mask'));
    const lab = this.layers.find((L) => L.disp.visible && L.kind === 'labels');
    const big = this.dims && this.dims[0] * this.dims[1] * this.dims[2] > 40e6;
    return {
      layers: vis.slice(0, 6).map((L) => ({
        id: L.id, clim: [L.disp.lo, L.disp.hi], gamma: L.disp.gamma, opacity: L.disp.opacity, iso: L.disp.iso,
        lut: L.kind === 'mask' ? Colormaps.lut('custom', L.disp.color) : Colormaps.lut(L.disp.cmap, L.disp.color),
      })),
      labels: lab ? { id: lab.id, opacity: lab.disp.opacity, selected: this.selectedLabel, onlySelected: lab.disp.onlySelected, hide: this.traceHideMask ? this.traceHideMask(lab) : 0, colors: this.traceColorUniforms ? this.traceColorUniforms(lab) : null } : null,
      mode: this.rs.mode, quality: interactive ? this.rs.quality * 0.6 : this.rs.quality, density: this.rs.density, attenuation: this.rs.attenuation,
      bg: Colormaps.hexToRgb(this.bgColor), box: this.rs.box, plane: this.planeUniform(), scale: interactive ? (big ? 0.5 : 0.7) : 1,
    };
  }
  draw3D() {
    const r = this.renderer;
    if (!r || this.glLost) return;
    if (!this.dims) { const gl = r.gl; gl.clearColor(0.06, 0.07, 0.09, 1); gl.clear(gl.COLOR_BUFFER_BIT); r.octx.clearRect(0, 0, r.overlay.width, r.overlay.height); return; }
    r.ortho = this.rs.ortho;
    try {
      r.render(this.render3DState(this.interacting));
    } catch (e) { this.error(e.message); return; }
    r.drawOverlay({
      box: this.rs.box, plane: this.planeUniform(), showBox: this.rs.showBox, showAxes: this.rs.showAxes, showScale: this.rs.showScale,
      boxColor: this.bgColor === '#ffffff' ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.4)',
      points: this.points ? { visible: this.points.visible, list: this.points.list, color: this.points.color, size: this.points.size } : null,
      lines: this.traceLines ? this.traceLines() : null, ends: this.traceEnds ? this.traceEnds() : null,
      // the other nuclei's traces while the whole image is shown (nuclei.js), under the one being edited
      others: this.nucOtherTraces ? this.nucOtherTraces().map((t) => ({ lines: this.traceLines(t), ends: this.traceEnds(t) })) : null,
    });
    const nVis = this.layers.filter((L) => L.disp.visible && (L.kind === 'intensity' || L.kind === 'mask')).length;
    $('#v3dBadge').textContent = '3D · ' + { mip: 'MIP', amip: 'Attenuated MIP', dvr: 'Translucent', iso: 'Iso-surface', minip: 'MinIP', avg: 'Average' }[this.rs.mode] + (nVis > 6 ? ' · showing first 6 visible layers' : '');
  }

  _events3D() {
    const el = $('#overlay');
    let drag = null;
    // Trace: the second click of a double-click finishes the trace in progress (and then does not reset the view)
    let lastClick = null, finishedByDbl = false;
    const kick = () => {
      this.interacting = true;
      clearTimeout(this._idleT);
      this._idleT = setTimeout(() => { this.interacting = false; this.requestRender('3d'); }, 160);
      this.requestRender('3d');
    };
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (!this.renderer) return;
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or lost pointer */ }
      finishedByDbl = false;
      drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, button: e.button, mode: e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : e.altKey ? 'roll' : 'rotate' };
      this.rs.autoRotate = false; this.ui.syncAutoRotate && this.ui.syncAutoRotate();
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      if (Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) > 3) drag.moved = true;
      if (!drag.moved) return;
      const cam = this.renderer.camera, h = el.clientHeight || 1;
      if (drag.mode === 'rotate') cam.rotate(dx * 0.008, dy * 0.008);
      else if (drag.mode === 'roll') cam.roll(dx * 0.008);
      else cam.pan(dx / h, dy / h, cam.viewHeight());
      kick();
    });
    const up = (e) => {
      const d = drag;
      drag = null;
      if (!d || d.moved || d.button !== 0 || this.tool !== 'trace' || !this.trace || !this.renderer) return;
      const lc = lastClick;
      lastClick = this.trace.clickMode === 'trace' && e.type === 'pointerup' ? { t: e.timeStamp, x: e.clientX, y: e.clientY } : null;
      if (lc && e.timeStamp - lc.t < 500 && Math.hypot(e.clientX - lc.x, e.clientY - lc.y) <= 8) {
        lastClick = null;
        if (this.trace.tip) { this.traceFinish(); finishedByDbl = true; }
        return;
      }
      const r = el.getBoundingClientRect(), R = this.renderer, M = R.lastMatrices || R.matrices();
      const [W3, H3, D3] = this.dims, [sx, sy, sz] = this.spacing, b = this.rs.box;
      const proj = (p) => {
        const t = [(p[0] / sx + 0.5) / W3, (p[1] / sy + 0.5) / H3, (p[2] / sz + 0.5) / D3];
        if (t[0] < b[0] || t[0] > b[3] || t[1] < b[1] || t[1] > b[4] || t[2] < b[2] || t[2] > b[5]) return null;
        return R.project(t, M);
      };
      this.traceClick(this.traceHit(proj, e.clientX - r.left, e.clientY - r.top), e);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.renderer) return;
      const cam = this.renderer.camera;
      cam.dist = Math.min(20, Math.max(0.02, cam.dist * Math.exp(e.deltaY * 0.0012)));
      cam.fitted = false;   // the clipping box no longer re-zooms the view (it still re-centres it)
      kick();
    }, { passive: false });
    el.addEventListener('dblclick', () => { if (finishedByDbl) { finishedByDbl = false; return; } this.resetCamera(); });
  }

  _globalEvents() {
    const vp = $('#viewport');
    ['dragenter', 'dragover'].forEach((t) => vp.addEventListener(t, (e) => { e.preventDefault(); document.body.classList.add('dragging'); }));
    ['dragleave', 'drop'].forEach((t) => vp.addEventListener(t, (e) => { e.preventDefault(); if (t === 'drop' || e.target === vp) document.body.classList.remove('dragging'); }));
    vp.addEventListener('drop', (e) => {
      const files = [...(e.dataTransfer.files || [])];
      if (!files.length) return;
      // Chrome / Edge: a handle on each dropped file, so a .traces or .regions file can be saved back to (asked for now:
      // the drop data is gone after this event). An image dropped with its regions file and traces opens with them all.
      const items = [...(e.dataTransfer.items || [])].filter((it) => it.kind === 'file');
      const hps = files.map((f, i) => (items[i] && items[i].getAsFileSystemHandle ? items[i].getAsFileSystemHandle().then((h) => (h && h.kind === 'file' ? h : null), () => null) : Promise.resolve(null)));
      Promise.all(hps).then((hs) => this.openFiles(files.map((file, i) => ({ file, handle: hs[i] }))));
    });
    window.addEventListener('keydown', (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;   // Ctrl on Windows, Cmd on a Mac
      if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); this.pickFile(); return; }
      if (mod && e.key.toLowerCase() === 's') {
        // with a trace: Save (back to its file, or Save as… if it has none); Shift: Save as…. Without a trace: the I/O tab
        e.preventDefault();
        if (e.repeat || !$('#modal').classList.contains('hidden')) return;   // not again while a dialog is open
        // without a trace, but with regions or notes (nuclei.js): those are what Save saves
        if (!this.trace && this.nucHasContent && this.nucHasContent()) {
          if (this.nucRegionsDirty()) this.nucWriteRegions(); else this.status('Nothing to save: the regions and notes are saved' + (this._nuc.regionsFile ? ' in ' + this._nuc.regionsFile.name : ''));
        } else if (!this.trace) this.ui.showTab('export');
        else if (e.shiftKey) this.saveTracesAs({ unassigned: !!this.ui.sntUnassigned });
        else this.saveTraces();
        return;
      }
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (e.key === 'Escape' && this.tool === 'regions') { this.nucEditToggle(false); return; }
      if (this.tool === 'notes' && this.pinKey && this.pinKey(e)) return;   // Place notes: Esc, Delete, Ctrl+Z (notes.js)
      if (e.key === 'Escape') {
        if (this.tool === 'trace') {
          const t = this.trace;
          // Esc drops a half-made route/link/stroke (or the selection in Select mode, or a highlight). It never leaves Edit
          // mode (2026-12-17, requested: a second Esc used to; ✎ or the toolbar leaves it), and never cancels an automatic
          // trace running in the background while you edit. Not even with no trace (2026-12-18, found by the tests:
          // with the trace gone, Esc fell through to the end here and switched editing off).
          if (t && (t.anchor != null || t.linkFrom || t.tip || this.traceStroke || (t.sel && t.clickMode === 'select') || t.hl)) { t.anchor = null; t.linkFrom = null; t.tip = null; t.sel = null; t.hl = null; this.traceStroke = null; this.traceHoverAt = null; this.ui.refreshTrace(); this.requestRender(); return; }
          this.ui.closeModal(); return;
        }
        if (this.trace && (this.trace.sel || this.trace.hl) && !this.worker.busy) { this.traceUnselect(); return; } // a segment, chromosome or axis picked from the trace tables to look at
        if (this.selectedLabel && !this.worker.busy) { // Esc clears a highlighted label first
          this.selectedLabel = 0; if (this.ui.labelSelected) this.ui.labelSelected(0); if (this.trace) this.ui.refreshTrace(); this.requestRender(); return;
        }
        if (this.worker.busy) this.cancelTask(); this.ui.closeModal(); this.tool = null; this.ui.syncTool && this.ui.syncTool();
      }
      if (!this.dims) return;
      const k = e.key;
      // Edit regions: Delete removes the selected region, Ctrl+Z undoes a region edit
      if (this.tool === 'regions') {
        // a left-out proposal selected: Delete removes it, Enter accepts it; otherwise Delete deletes the selected region
        const rs = this._nuc && this._nuc.rejSel != null ? this._nuc.rejSel : null;
        if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (rs != null) this.nucDismissRejected(rs); else { const r = this.nucActive(); if (r) this.nucDelete(r.id); } return; }
        if (k === 'Enter' && rs != null) { e.preventDefault(); this.nucAcceptRejected(rs); return; }
        if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); this.nucUndo(); return; }
      }
      // N / Shift+N: the next / previous nucleus
      if ((k === 'n' || k === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey && this.nucNext && this._nuc && this._nuc.list.length) { this.nucNext(e.shiftKey ? -1 : 1); return; }
      // chromosomes or an axis highlighted from their rows: with Edit on, Delete (or Backspace, unless a trace is being
      // drawn) deletes them, whatever the click mode (it stays as it is); with Edit off it only says how
      if (this.trace && this.trace.hl && !e.shiftKey && !e.ctrlKey && !e.metaKey && (k === 'Delete' || (k === 'Backspace' && !(this.tool === 'trace' && this.trace.tip)))) {
        e.preventDefault();
        if (this.tool === 'trace') this.traceDeleteHl();
        else this.toast('Editing is off: click ✎ Edit traces first, then Delete deletes what is highlighted');
        return;
      }
      if (this.tool === 'trace' && this.trace) {
        const m = /^Digit(\d)$/.exec(e.code) || /^Numpad(\d)$/.exec(e.code);
        if (m) { e.preventDefault(); this.traceDigit(+m[1], e.shiftKey); return; }
        if (k === 'Backspace' && this.trace.tip) { e.preventDefault(); if (this.trace.tip.kind === 'node') this.traceUndo(); else this.traceFinish(); return; } // while tracing: take back the last stretch (or the start point)
        // what is highlighted goes, in any click mode: a segment or link picked ([ / ], Select mode), or in Trace the
        // trace picked to extend; with nothing highlighted, the Erase tool
        if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); if (!this.traceDeleteLit()) this.traceDigit(-1); return; }
        if (k === 'b' || k === 'B') { this.traceToggleBridge(); return; }
        // F: split the trace in progress into its two axes (or pair them up again); Shift+F: an axis synapses again here,
        // with a new partner; Tab: the other axis
        if ((k === 'f' || k === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); this.traceSplit(e.shiftKey); return; }
        if (k === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && this.traceSwitchAxis()) { e.preventDefault(); return; }
        if (k === 'Enter' && this.trace.tip) { e.preventDefault(); this.traceFinish(); return; } // finish the trace being drawn
        if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); this.traceUndo(); return; }
      }
      if (k === '1') this.setView('3d');
      else if (k === '2') this.setView('xy');
      else if (k === '3') this.setView('ortho');
      else if (k === 'r' || k === 'R') this.resetCamera();
      else if (k === ' ') { e.preventDefault(); this.rs.autoRotate = !this.rs.autoRotate; this.ui.syncAutoRotate(); this.requestRender('3d'); }
      else if (k === 'ArrowUp' || k === 'PageUp' || k === 'ArrowDown' || k === 'PageDown') {
        e.preventDefault();
        const d = (k === 'ArrowUp' || k === 'PageUp' ? -1 : 1) * (k.startsWith('Page') || e.shiftKey ? 10 : 1);
        this.cursor[2] = clampInt(this.cursor[2] + d, 0, this.dims[2] - 1);
        this.cursorChanged();
      } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault();
        const L = this.selected;
        if (L) { L.disp.visible = !L.disp.visible; this.displayChanged(L); }
      } else if (k === 'h' || k === 'H') this.ui.toggleHelp();
      else if ((k === 't' || k === 'T') && this.trace && !e.ctrlKey && !e.metaKey && !e.altKey) this.traceToggleVisible();
      else if ((k === 'm' || k === 'M') && this.pinToggleShown && !e.ctrlKey && !e.metaKey && !e.altKey) this.pinToggleShown(); // notes in the image (notes.js)
      else if ((k === 'd' || k === 'D') && this.depthToggle && !e.ctrlKey && !e.metaKey && !e.altKey) this.depthToggle(); // depth context in the slices (depth.js)
      else if ((k === '[' || k === ']') && this.trace) this.traceStepSegment(k === ']' ? 1 : -1); // previous / next segment along the chromosome whose row was clicked
      else if (k === 'Delete' && this.selected && e.shiftKey) this.removeLayer(this.selectedId);
    });
    window.addEventListener('beforeunload', (e) => { if (this.history.length > 1 || (this.traceUnsaved && this.traceUnsaved()) || (this.nucAnyUnsaved && this.nucAnyUnsaved())) { e.preventDefault(); e.returnValue = ''; } });
  }
  cancelTask() {
    this.worker.cancel();
    if (this.pool) this.pool.forEach((w) => { if (w.busy) w.cancel(); });
    this.busy(false); this.status('Cancelled.');
  }

  // ------------------------------------------------------------- cursor / hover
  setCursor(v, fromClick) {
    if (!this.dims) return;
    this.cursor = v.map((x, i) => clampInt(x, 0, this.dims[i] - 1));
    if (fromClick) {
      const lab = this.layers.find((L) => L.disp.visible && L.kind === 'labels');
      if (lab) {
        const [W, H] = this.dims;
        const id = lab.data[(this.cursor[2] * H + this.cursor[1]) * W + this.cursor[0]];
        if (id !== this.selectedLabel) { this.selectedLabel = id; this.ui.labelSelected(id); this.requestRender('3d'); }
      }
    }
    this.cursorChanged();
  }
  cursorChanged() { this.requestRender('2d'); }
  /**
   * 3D view: turn around the middle of the clipping box (the whole volume when there is none) and zoom so the box
   * fills the view. keepZoom: only move the centre (the user has zoomed in or out since the last framing).
   */
  frameCamera(keepZoom = false) {
    const R = this.renderer;
    if (!R || !this.dims) return;
    const cam = R.camera, b = this.rs.box, ext = R.extent || [1, 1, 1];
    cam.target = [0, 1, 2].map((k) => ((b[k] + b[k + 3]) / 2 - 0.5) * ext[k]);   // world = (texture - 0.5) × extent
    if (!keepZoom) {
      cam.dist = Math.max(0.02, 2.4 * Math.max(...[0, 1, 2].map((k) => (b[k + 3] - b[k]) * ext[k])));   // 2.4: the whole volume
      cam.fitted = true;
    }
  }
  /** Reset the 3D view (R, double-click, the Camera buttons): a preset direction, framing the clipping box. */
  resetCamera(view) {
    if (!this.renderer) return;
    this.renderer.camera.reset(view || (this.dims && this.dims[2] > 1 ? 'oblique' : 'xy'));
    this.frameCamera();
    this.requestRender('3d');
  }
  /**
   * Ortho: the three panes show the same place at the same scale. XY and XZ share x (left-right), XY and YZ share y
   * (up-down), XZ and YZ share z. After a pane is zoomed or panned, the other two follow.
   */
  syncOrtho(src) {
    if (this.view !== 'ortho' || !this.sliceViews) return;
    const { xy, xz, yz } = this.sliceViews;
    const X = src.axis === 'yz' ? xy.cx : src.cx;
    const Y = src.axis === 'xy' ? src.cy : src.axis === 'yz' ? src.cy : xy.cy;
    const Z = src.axis === 'xz' ? src.cy : src.axis === 'yz' ? src.cx : xz.cy;
    const set = (v, cx, cy) => { if (v === src) return; v.zoom = src.zoom; v.cx = cx; v.cy = cy; v.fitted = src.fitted; v.draw(); };
    set(xy, X, Y); set(xz, X, Z); set(yz, Z, Y);
  }
  /**
   * The clipping box changed: views that were framing the box (or the whole image) frame the new box, and the
   * cursor moves into the box where it had fallen outside it, so every pane shows the region. (Slices hide
   * everything outside the box, so a cursor outside it would leave a pane empty.)
   */
  boxChanged() {
    if (!this.dims) return;
    const r = this.roiBox(), c = this.cursor;
    if (r.w >= 1 && r.h >= 1 && r.d >= 1) {
      [[r.x0, r.w], [r.y0, r.h], [r.z0, r.d]].forEach(([a, n], k) => { if (c[k] < a || c[k] >= a + n) c[k] = a + (n >> 1); });
    }
    this.orthoSplit();   // Ortho panes sized to the box (the sizes are read below, so the refit uses them)
    const views = Object.values(this.sliceViews).filter((s) => s.host.clientWidth && s.fitted);
    if (this.view === 'ortho') { if (views.length) views[0].fit(); } else views.forEach((s) => s.fit());
    this.ui.syncZSlider && this.ui.syncZSlider();
    // 3D: turn around the middle of the new box; re-zoom too, unless the user has zoomed since the view was framed
    if (this.renderer) this.frameCamera(this.renderer.camera.fitted === false);
    this.requestRender();
  }
  selectLabel(id, jump) {
    this.selectedLabel = id;
    if (jump && this.table) {
      const row = this.table.rows.find((r) => r.label === id);
      if (row) this.cursor = [row.cx / this.spacing[0], row.cy / this.spacing[1], row.cz / this.spacing[2]].map((v, i) => clampInt(v, 0, this.dims[i] - 1));
    }
    this.requestRender();
  }
  hover(v) {
    const el = $('#hoverInfo');
    if (!v || !this.dims) { el.textContent = ''; return; }
    const [W, H, D] = this.dims;
    if (v[0] < 0 || v[1] < 0 || v[2] < 0 || v[0] >= W || v[1] >= H || v[2] >= D) { el.textContent = ''; return; }
    const i = (v[2] * H + v[1]) * W + v[0];
    const [sx, sy, sz] = this.spacing;
    const vals = this.layers.filter((L) => L.disp.visible).slice(0, 5).map((L) => {
      const x = L.data[i];
      return `${L.name.length > 14 ? L.name.slice(0, 13) + '…' : L.name}: ${L.kind === 'labels' ? (x ? '#' + x : '–') : fmtNum(x)}`;
    });
    el.textContent = `x ${v[0]}  y ${v[1]}  z ${v[2]}  (${(v[0] * sx).toFixed(2)}, ${(v[1] * sy).toFixed(2)}, ${(v[2] * sz).toFixed(2)} µm)   ${vals.join('  ·  ')}`;
  }

  previewState() {
    const p = this.preview;
    if (!p || !p.layer || !this.layers.includes(p.layer)) return null;
    return Object.assign({ key: [p.layer.id, p.value, p.low, p.high, p.invert].join('|') }, p);
  }
  setPreview(p) { this.preview = p; this.requestRender('2d'); }

  // ------------------------------------------------------------- processing
  log(msg) {
    this.history.push({ time: new Date(), msg });
    this.ui.refreshHistory && this.ui.refreshHistory();
  }
  describeParams(def, params) {
    return def.params.filter((p) => !p.show || p.show(params)).map((p) => {
      const v = params[p.k];
      const opt = p.options && p.options.find((o) => o[0] === v);
      // the unit: p.unit (analyses, since 2026-12-16), or "(µm)" in the label (processing steps); a blank is automatic
      const unit = p.unit ? (p.unit === '°' ? '°' : ' ' + p.unit) : /µm\)/.test(p.label) ? ' µm' : '';
      return `${p.label.replace(/ \(.*\)/, '')}=${opt ? opt[1] : v === '' ? 'auto' : v + unit}`;
    }).join(', ');
  }
  async runOp(def, inputs, params, opts = {}) {
    if (!this.dims) return null;
    // Analyze-tab operations (def.roi) look only inside the clipping box; their results come back in
    // whole-image coordinates (layers full size, positions and voxel indices shifted by the box corner)
    const part = def.roi ? this.roiPart() : null;
    if (part === false) return this.error('The clipping box is empty');
    const args = part ? this.roiArgs(def, inputs, params, part)
      : { op: def.id, inputs: inputs.map((L) => (L ? { data: L.data, kind: L.kind, dtype: L.dtype } : null)).filter(Boolean), dims: this.dims, spacing: this.spacing, params };
    const res = await this.task(def.name + (part ? ' in the clipping box…' : '…'), (p) => this.worker.call('op', args, [], p));
    if (!res) return null;
    // opts.keepLocal (a nucleus's trace): layers stay box-sized and are not added; the caller places them
    if (part) this.roiResult(res, part, { layers: !opts.keepLocal });
    if (opts.keepLocal) {
      this.log(def.name + (part ? ', clipping box ' + this.roiText(part) : '') + (res.info ? ' → ' + res.info : ''));
      this.status((res.info ? res.info + ' — ' : '') + def.name + ' finished' + (this.lastTaskTime ? ` in ${this.lastTaskTime.toFixed(1)} s` : '') + '.');
      return { res, part };
    }
    const desc = def.name + (def.params.length ? ' (' + this.describeParams(def, params) + ')' : '') + (part ? ', clipping box ' + this.roiText(part) : '');
    const src = inputs[0];
    let last = null;
    for (const out of res.layers) {
      const short = out.name || (def.short ? def.short(params) : def.name);
      const inherit = out.kind === 'intensity' && src && src.kind === 'intensity' ? { cmap: src.disp.cmap, color: src.disp.color } : {};
      last = this.addLayer({
        name: short + ' · ' + (src ? src.name.replace(/^.* · /, '') : ''), kind: out.kind, data: out.data, dtype: out.dtype, range: out.range,
        history: [...(src ? src.history : []), desc], source: src ? src.source : null, disp: inherit,
      });
    }
    const t = this.lastTaskTime ? ` in ${this.lastTaskTime.toFixed(1)} s` : '';
    this.log(desc + (inputs.length ? ' on "' + inputs.filter(Boolean).map((l) => l.name).join('", "') + '"' : '') + (res.info ? ' → ' + res.info : ''));
    this.status((res.info ? res.info + ' — ' : '') + def.name + ' finished' + t + '.');
    return { res, layer: last };
  }

  // ------------------------------------------------------------- clipping box as region of interest
  /** The clipping box in whole voxels (the same rounding as Crop to box). */
  roiBox() {
    const [W, H, D] = this.dims, b = this.rs.box;
    const x0 = Math.floor(b[0] * W), y0 = Math.floor(b[1] * H), z0 = Math.floor(b[2] * D);
    const w = Math.ceil(b[3] * W) - x0, h = Math.ceil(b[4] * H) - y0, d = Math.ceil(b[5] * D) - z0;
    return { x0, y0, z0, w, h, d, W, H, D, full: w === W && h === H && d === D };
  }
  /** The box when it is smaller than the image, null when it covers everything, false when it is empty. */
  roiPart() {
    const r = this.roiBox();
    return r.w < 1 || r.h < 1 || r.d < 1 ? false : r.full ? null : r;
  }
  roiText(r) { return `x ${r.x0}–${r.x0 + r.w - 1}, y ${r.y0}–${r.y0 + r.h - 1}, z ${r.z0}–${r.z0 + r.d - 1}`; }
  /** Is a position (µm) inside the clipping box? The same test as the 3D view's overlay; slices hide what is not. */
  inClipBox(p) {
    const b = this.rs.box;
    if (b[0] <= 0 && b[1] <= 0 && b[2] <= 0 && b[3] >= 1 && b[4] >= 1 && b[5] >= 1) return true;
    const [W, H, D] = this.dims, [sx, sy, sz] = this.spacing;
    const x = (p[0] / sx + 0.5) / W, y = (p[1] / sy + 0.5) / H, z = (p[2] / sz + 0.5) / D;
    return x >= b[0] && x <= b[3] && y >= b[1] && y <= b[4] && z >= b[2] && z <= b[5];
  }
  roiCrop(a, r) {
    const out = new a.constructor(r.w * r.h * r.d);
    for (let z = 0; z < r.d; z++) for (let y = 0; y < r.h; y++) {
      const s = ((z + r.z0) * r.H + (y + r.y0)) * r.W + r.x0;
      out.set(a.subarray(s, s + r.w), (z * r.h + y) * r.w);
    }
    return out;
  }
  /** Box-sized data back into a whole-image array (zero outside the box). */
  roiPaste(a, r) {
    const out = new a.constructor(r.W * r.H * r.D);
    for (let z = 0; z < r.d; z++) for (let y = 0; y < r.h; y++) {
      const o = (z * r.h + y) * r.w;
      out.set(a.subarray(o, o + r.w), ((z + r.z0) * r.H + (y + r.y0)) * r.W + r.x0);
    }
    return out;
  }
  /** Worker arguments for an operation on the box only (params.roiParams adapts slice numbers and the like). */
  roiArgs(def, inputs, params, r) {
    const prm = def.roiParams ? def.roiParams(params, r) : params;
    return { op: def.id, inputs: inputs.filter(Boolean).map((L) => ({ data: this.roiCrop(L.data, r), kind: L.kind, dtype: L.dtype })), dims: [r.w, r.h, r.d], spacing: this.spacing, params: prm };
  }
  /** Puts a box-sized result in whole-image coordinates, in place. o.layers false: leave its layers box-sized. */
  roiResult(res, r, o = {}) {
    const [sx, sy, sz] = this.spacing, off = [r.x0 * sx, r.y0 * sy, r.z0 * sz], vo = [r.x0, r.y0, r.z0];
    const um = (p) => p.map((v, k) => (k < 3 ? v + off[k] : v));   // new arrays: positions may be shared
    const PW = r.w * r.h;
    const vox = (i) => { const z = Math.floor(i / PW), q = i - z * PW, y = Math.floor(q / r.w); return ((z + r.z0) * r.H + y + r.y0) * r.W + q - y * r.w + r.x0; };
    if (o.layers !== false) for (const L of res.layers || []) L.data = this.roiPaste(L.data, r);
    if (res.points) for (const q of res.points) { q.x += r.x0; q.y += r.y0; q.z += r.z0; }               // voxels
    if (res.table) for (const row of res.table) {                                                          // centroids in µm, bbox in voxels
      row.cx += off[0]; row.cy += off[1]; row.cz += off[2];
      if (row.bbox) row.bbox = row.bbox.map((v, k) => v + vo[k % 3]);
    }
    const T = res.trace;
    if (T) {                                                                                               // µm positions and voxel indices
      for (const e of T.edges) { e.pts = e.pts.map(um); e.vox = Int32Array.from(e.vox, vox); }
      for (const id of Object.keys(T.nodes)) T.nodes[id] = um(T.nodes[id]);
      for (const b of T.bridges || []) { b.pa = um(b.pa); b.pb = um(b.pb); }
      for (const c of T.gapCands || []) { c.pa = um(c.pa); c.pb = um(c.pb); }
      T.roi = { x0: r.x0, y0: r.y0, z0: r.z0, w: r.w, h: r.h, d: r.d };
    }
    if (res.info) res.info += ' (clipping box)';
  }

  cropToBox() {
    if (!this.dims) return;
    const r = this.roiBox(), { x0, y0, z0 } = r, nw = r.w, nh = r.h, nd = r.d, x1 = x0 + nw, y1 = y0 + nh, z1 = z0 + nd;
    if (nw < 1 || nh < 1 || nd < 1) return this.error('Clipping box is empty');
    if (r.full) return this.toast('Set a clipping box first (Render tab › Clipping box).');
    for (const L of this.layers) {
      L.data = this.roiCrop(L.data, r);
      L.history = [...L.history, `Cropped to x ${x0}–${x1 - 1}, y ${y0}–${y1 - 1}, z ${z0}–${z1 - 1}`];
    }
    if (this.points) this.points.list = this.points.list.filter((q) => q.x >= x0 && q.x < x1 && q.y >= y0 && q.y < y1 && q.z >= z0 && q.z < z1).map((q) => Object.assign({}, q, { x: q.x - x0, y: q.y - y0, z: q.z - z0 }));
    this.log(`Cropped all layers to ${nw}×${nh}×${nd} (x ${x0}–${x1 - 1}, y ${y0}–${y1 - 1}, z ${z0}–${z1 - 1})`);
    this.geometryChanged([nw, nh, nd], this.spacing);
  }
  binVolume(fxy, fz) {
    if (!this.dims) return;
    const [W, H, D] = this.dims, nw = Math.floor(W / fxy), nh = Math.floor(H / fxy), nd = Math.max(1, Math.floor(D / fz));
    if (nw < 2 || nh < 2) return this.error('Volume too small to bin');
    const P = W * H;
    for (const L of this.layers) {
      const out = new L.data.constructor(nw * nh * nd), a = L.data, isInt = L.dtype !== 'float32';
      const nk = fxy * fxy * Math.min(fz, D);
      for (let z = 0; z < nd; z++) for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        let s = 0, m = 0;
        for (let dz = 0; dz < Math.min(fz, D); dz++) for (let dy = 0; dy < fxy; dy++) {
          const row = (z * fz + dz) * P + (y * fxy + dy) * W + x * fxy;
          for (let dx = 0; dx < fxy; dx++) { const v = a[row + dx]; s += v; if (v > m) m = v; }
        }
        const o = (z * nh + y) * nw + x;
        out[o] = L.kind === 'labels' ? m : L.kind === 'mask' ? (s / nk >= 0.5 ? 1 : 0) : isInt ? Math.round(s / nk) : s / nk;
      }
      L.data = out;
      L.history = [...L.history, `Binned ${fxy}×${fxy}×${Math.min(fz, D)}`];
    }
    if (this.points) this.points.list = this.points.list.map((q) => Object.assign({}, q, { x: q.x / fxy, y: q.y / fxy, z: q.z / Math.min(fz, D) }));
    this.log(`Binned all layers ${fxy}×${fxy}×${Math.min(fz, D)} → ${nw}×${nh}×${nd}`);
    const sp = this.spacing;
    this.geometryChanged([nw, nh, nd], [sp[0] * fxy, sp[1] * fxy, sp[2] * Math.min(fz, D)]);
  }
  geometryChanged(dims, spacing) {
    this.dims = dims; this.spacing = spacing;
    this.table = null; this.selectedLabel = 0; this.profileLine = null; this.trace = null;
    this.rs.box = [0, 0, 0, 1, 1, 1];
    if (this.renderer) { this.renderer.setGeometry(dims, spacing); this.frameCamera(this.renderer.camera.fitted === false); }   // cropped: the box is now the volume
    for (const L of this.layers) {
      L.range = L.kind === 'mask' ? [0, 1] : this.proc.minmax(L.data);
      L.hist = this.computeHist(L);
      L.version++;
      this.upload(L);
    }
    this.cursor = this.dims.map((d) => Math.floor(d / 2));
    Object.values(this.sliceViews).forEach((s) => { s.zoom = 0; s.offKey = ''; });
    this.layoutViews();
    this.layersChanged();
    this.ui.volumeChanged();
  }
}

/* SynaptoSnap — notes placed in the image.

   A note points at a place in the volume: a point (its anchor, µm) and a text box (its label, µm), joined by a line.
   Notes belong to the nucleus whose region holds their anchor (the smallest, where regions overlap); with no region
   around it, to the whole image, which then counts as one nucleus the size of the volume. That is worked out from
   the positions whenever it matters (export, the list), so drawing, moving or deleting regions never strands a note.
   They are saved in the regions file (nuclei.js: Export…, `pins`), never in the .traces files, which stay as SNT
   reads them.

   Notes are shown in the XY view (Slice, and Ortho's XY pane) and in 3D, but not in Ortho's XZ / YZ panes, where
   their boxes would cover the image seen from the side. They are placed in the XY view.

   Notes tool (Analyze › Nuclei, "Place notes"): in the XY view, click the point a note is about (it lands as a trace
   click does: on a max projection, at the brightest depth under the click), then where its text goes; type, Enter.
   Drag a note's box or its point to move it, double-click the box to edit the text, Delete removes the selected
   note, Ctrl+Z undoes. M shows or hides every note (as T does the traces). */
(function () {
  if (typeof App === 'undefined' || typeof UI === 'undefined') return;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const FONT = '12px Lato, Segoe UI, sans-serif', BOX_W = 220, PAD = 5, LINE_H = 15;
  // the house colours: gold for the point (something to look at), light steel for the box, white when selected
  const COL = { anchor: '#debb1d', box: '#96a8c1', sel: '#ffffff', text: '#ffffff', bg: 'rgba(15,19,21,0.88)' };

  // ------------------------------------------------------------------ geometry in a slice view
  /** The coordinate of µm point p along the view's own axis (its depth there). */
  const alongOf = (view, p) => (view.axis === 'xy' ? p[2] : view.axis === 'xz' ? p[1] : p[0]);
  /** The µm point at image position (u, v) of a slice view (as toImage gives it), `along` deep along its axis. */
  function viewPoint(app, view, u, v, along) {
    const [sx, sy, sz] = app.spacing, a = u - 0.5, b = v - 0.5;
    return view.axis === 'xy' ? [a * sx, b * sy, along] : view.axis === 'xz' ? [a * sx, along, b * sz] : [along, b * sy, a * sz];
  }
  /** Screen position of µm point p in a slice view. */
  function screenOf(app, view, p) {
    const [sx, sy, sz] = app.spacing, ax = view.axis;
    const m = ax === 'xy' ? [p[0] / sx, p[1] / sy] : ax === 'xz' ? [p[0] / sx, p[2] / sz] : [p[2] / sz, p[1] / sy];
    return view.toScreen(m[0] + 0.5, m[1] + 0.5);
  }
  /** Depth (µm) of the slice a view shows. */
  function sliceDepth(app, view) {
    const [sx, sy, sz] = app.spacing;
    return view.index * (view.axis === 'xy' ? sz : view.axis === 'xz' ? sy : sx);
  }
  const projected = (app, view) => (window.isProjected ? window.isProjected(app, view.axis) : false);

  // ------------------------------------------------------------------ drawing (XY views and 3D)
  /** Lines of text wrapped to the box width (newlines kept). */
  function wrap(ctx, text) {
    const out = [], max = BOX_W - 2 * PAD;
    for (const para of (text || '').split('\n')) {
      let line = '';
      for (const w of para.split(/(\s+)/)) {
        if (!w) continue;
        const next = line + w;
        if (line && ctx.measureText(next).width > max) { out.push(line.trimEnd()); line = w.trimStart(); } else line = next;
      }
      out.push(line);
    }
    return out;
  }
  /**
   * Draw notes on a 2D canvas: items [{ pin, A: anchor screen [x, y], L: label screen [x, y], alpha }], sel: the
   * selected note's id. Returns where each was drawn ({ pin, A, box: [x, y, w, h] }) for clicks.
   */
  function drawPins(ctx, items, sel) {
    const hits = [];
    if (!items.length) return hits;
    ctx.save();
    ctx.font = FONT; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.setLineDash([]); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const cw = ctx.canvas.clientWidth || ctx.canvas.width, ch = ctx.canvas.clientHeight || ctx.canvas.height;
    for (const { pin, A, L, alpha } of items) {
      const on = pin.id === sel, lines = pin.text ? wrap(ctx, pin.text) : ['(no text)'];
      const w = Math.min(BOX_W, Math.max(...lines.map((s) => ctx.measureText(s).width)) + 2 * PAD), h = lines.length * LINE_H + 2 * PAD - 2;
      const x = clamp(L[0] - w / 2, 2, Math.max(2, cw - w - 2)), y = clamp(L[1] - h / 2, 2, Math.max(2, ch - h - 2));
      ctx.globalAlpha = alpha;
      // the line from the point to the nearest point of the box
      const qx = clamp(A[0], x, x + w), qy = clamp(A[1], y, y + h);
      if (Math.hypot(qx - A[0], qy - A[1]) > 1) {
        ctx.strokeStyle = '#000'; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(qx, qy); ctx.stroke();
        ctx.strokeStyle = on ? COL.sel : COL.box; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(qx, qy); ctx.stroke();
      }
      ctx.fillStyle = COL.bg; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = on ? COL.sel : COL.box; ctx.lineWidth = on ? 2 : 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = pin.text ? COL.text : '#9aa0a6';
      lines.forEach((s, i) => ctx.fillText(s, x + PAD, y + PAD + i * LINE_H));
      // the point, on top
      ctx.fillStyle = COL.anchor; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(A[0], A[1], on ? 4.5 : 3.5, 0, 6.2832); ctx.fill(); ctx.stroke();
      hits.push({ pin, A, box: [x, y, w, h] });
    }
    ctx.restore();
    return hits;
  }
  /** A note's anchor on a slice view: how visible (1 near the slice, fading further away), or 0 when not shown. */
  function pinAlpha(app, view, pin) {
    if (!app.inClipBox(pin.at)) return 0;
    if (projected(app, view)) return 1;
    const depth = window.traceDepth ? window.traceDepth(app) : 0.15, d = Math.abs(alongOf(view, pin.at) - sliceDepth(app, view));
    return d <= depth ? 1 : Math.max(0.3, 1 - ((d - depth) / (4 * depth)) * 0.7);
  }
  /** XY views (Slice, and Ortho's XY pane; not XZ / YZ): the notes (and the one being placed). Called from SliceView.draw. */
  window.drawNotePins = function (view, ctx) {
    const app = view.app, N = app._nuc;
    view._pinHits = [];
    if (!N || !app.dims || view.axis !== 'xy') return;
    if (app.pinsShown === true && N.pins && N.pins.length) {
      const items = [];
      for (const pin of N.pins) {
        const alpha = pinAlpha(app, view, pin);
        if (alpha > 0) items.push({ pin, A: screenOf(app, view, pin.at), L: screenOf(app, view, pin.label), alpha });
      }
      // faded ones underneath
      items.sort((a, b) => a.alpha - b.alpha);
      view._pinHits = drawPins(ctx, items, app._pinSel);
    }
    // placing a note: its point, and a dashed line to the mouse
    const d = app._pinDraft;
    if (app.tool === 'notes' && d && d.view === view) {
      const A = screenOf(app, view, d.at), hv = app._pinHover && app._pinHover.view === view ? app._pinHover : null;
      ctx.save();
      if (hv) { ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.85; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(hv.mx, hv.my); ctx.stroke(); ctx.setLineDash([]); }
      ctx.globalAlpha = 1; ctx.fillStyle = COL.anchor; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(A[0], A[1], 4.5, 0, 6.2832); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  };
  // 3D: drawn over everything else on the overlay, where the anchor is inside the clipping box (and the plane)
  if (typeof VolumeRenderer !== 'undefined') {
    const orig = VolumeRenderer.prototype.drawOverlay;
    VolumeRenderer.prototype.drawOverlay = function (o) {
      orig.call(this, o);
      const app = window.app, N = app && app._nuc;
      if (!N || !N.pins || !N.pins.length || app.pinsShown !== true || !this.dims) return;
      const M = this.lastMatrices || this.matrices(), [W3, H3, D3] = this.dims, [sx, sy, sz] = this.spacing, box = o.box || [0, 0, 0, 1, 1, 1];
      const pl = o.plane && o.plane.on ? o.plane : null;
      const toTex = (p) => [(p[0] / sx + 0.5) / W3, (p[1] / sy + 0.5) / H3, (p[2] / sz + 0.5) / D3];
      const inside = (t) => t[0] >= box[0] && t[0] <= box[3] && t[1] >= box[1] && t[1] <= box[4] && t[2] >= box[2] && t[2] <= box[5] &&
        (!pl || pl.normal[0] * t[0] + pl.normal[1] * t[1] + pl.normal[2] * t[2] + pl.offset >= 0);
      const items = [];
      for (const pin of N.pins) {
        const ta = toTex(pin.at);
        if (!inside(ta)) continue;
        const A = this.project(ta, M), L = this.project(toTex(pin.label), M);
        if (A && L) items.push({ pin, A, L, alpha: 1 });
      }
      this._pinHits = drawPins(this.octx, items, app._pinSel);
    };
  }

  // ------------------------------------------------------------------ the app
  Object.assign(App.prototype, {
    /** The nucleus a note belongs to: the smallest region holding its anchor, or null (the whole image). */
    pinOwner(pin) {
      const N = this._nuc;
      if (!N || !this.dims) return null;
      const [sx, sy, sz] = this.spacing, v = [pin.at[0] / sx, pin.at[1] / sy, pin.at[2] / sz];
      let best = null, bv = Infinity;
      for (const r of N.list) {
        const b = r.box;
        if (v[0] < b[0] - 0.5 || v[0] > b[3] - 0.5 || v[1] < b[1] - 0.5 || v[1] > b[4] - 0.5 || v[2] < b[2] - 0.5 || v[2] > b[5] - 0.5) continue;
        const vol = (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]);
        if (vol < bv) { bv = vol; best = r; }
      }
      return best;
    },
    /** The notes of region r (null: those of the whole image, in no region). */
    pinsOf(r) { const N = this._nuc; return N && N.pins ? N.pins.filter((p) => this.pinOwner(p) === r) : []; },
    /** Notes changed: unsaved until the next Export…, and redrawn. */
    pinChanged() {
      const N = this.nucState();
      N.notesUnsaved = true;
      this.ui.refreshNuclei(); this.requestRender();
    },
    pinSnapshot() {
      const N = this.nucState();
      N.pinUndo.push(N.pins.map((p) => ({ id: p.id, at: p.at.slice(), label: p.label.slice(), text: p.text })));
      if (N.pinUndo.length > 50) N.pinUndo.shift();
    },
    pinUndo() {
      const N = this._nuc;
      if (!N || !N.pinUndo.length) return this.toast('No note change to undo');
      N.pins = N.pinUndo.pop();
      if (!N.pins.some((p) => p.id === this._pinSel)) this._pinSel = null;
      this.pinChanged();
    },
    /** Show or hide every note (key M). */
    pinToggleShown(on = this.pinsShown !== true) {
      this.pinsShown = on;
      this.ui.refreshNuclei(); this.requestRender();
      const n = this._nuc && this._nuc.pins ? this._nuc.pins.length : 0;
      if (n || !on) this.toast(on ? 'Notes shown' : 'Notes hidden — press M to show them again');
    },
    /** The Notes tool: click a point, then where the text goes. Notes are shown while it is on. */
    pinToolToggle(on = this.tool !== 'notes') {
      if (!this.dims) return;
      this._pinDraft = null; this._pinDrag = null;
      if (on) {
        if (this.tool === 'trace') this.ui.toggleTraceEdit();
        if (this.tool === 'regions') this.nucEditToggle(false);
        this.nucState();
        this.tool = 'notes';
        this.pinsShown = true; // (hidden by default: placing notes shows them)
        this.toast(this.view === '3d' ? 'Notes are placed in the XY view (Slice, or Ortho\'s XY pane): click the point a note is about, then where its text goes' : 'In the XY view, click the point the note is about, then where its text goes');
      } else {
        this.pinCloseEditor(true);
        this.tool = null;
        for (const v of Object.values(this.sliceViews || {})) v.canvas.style.cursor = '';
      }
      this.ui.syncTool(); this.ui.refreshNuclei(); this.requestRender();
    },
    /** The note (and part: 'anchor' or 'label') under a point of a slice view. */
    pinHit(view, mx, my) {
      const hits = view._pinHits || [];
      for (let i = hits.length - 1; i >= 0; i--) if (Math.hypot(hits[i].A[0] - mx, hits[i].A[1] - my) <= 7) return { pin: hits[i].pin, part: 'anchor' };
      for (let i = hits.length - 1; i >= 0; i--) { const [x, y, w, h] = hits[i].box; if (mx >= x - 2 && mx <= x + w + 2 && my >= y - 2 && my <= y + h + 2) return { pin: hits[i].pin, part: 'label' }; }
      return null;
    },
    /**
     * The anchor for a click at (u, v) of a slice view: the clicked point at the slice's depth; on a max projection
     * (Slice's XY, or an Ortho pane's), at the brightest depth under it along that view's own depth (on the ZYP1 channel,
     * else the first one shown), within the clipping box.
     */
    pinAnchorAt(view, u, v) {
      const p = viewPoint(this, view, u, v, sliceDepth(this, view));
      if (!projected(this, view)) return p;
      const [W, H, D] = this.dims, sp = this.spacing, N = W * H * D, lim = [W, H, D];
      const L = (this.nucRole && this.nucRole('ZYP1')) || this.layers.find((x) => x.kind === 'intensity' && x.disp.visible && x.data && x.data.length === N);
      if (!L) return p;
      const k = view.axis === 'xy' ? 2 : view.axis === 'xz' ? 1 : 0, r = this.roiBox();
      const lo = [r.x0, r.y0, r.z0][k], hi = lo + [r.w, r.h, r.d][k];
      const q = p.map((x, j) => Math.round(x / sp[j])), [i1, i2] = [0, 1, 2].filter((j) => j !== k);
      let best = -Infinity, bk = q[k];
      for (let t = Math.max(0, lo); t < Math.min(lim[k], hi); t++) for (let d1 = -1; d1 <= 1; d1++) for (let d2 = -1; d2 <= 1; d2++) {
        const s = q.slice(); s[k] = t; s[i1] += d1; s[i2] += d2;
        if (s[i1] < 0 || s[i2] < 0 || s[i1] >= lim[i1] || s[i2] >= lim[i2]) continue;
        const val = L.data[(s[2] * H + s[1]) * W + s[0]];
        if (val > best) { best = val; bk = t; }
      }
      p[k] = bk * sp[k];
      return p;
    },
    /** Pointer events of a slice view while the Notes tool is on (slices.js). */
    pinPointer(type, view, mx, my, e) {
      const [u, v] = view.toImage(mx, my);
      if (type === 'hover') {
        this._pinHover = { view, mx, my };
        view.canvas.style.cursor = this.pinHit(view, mx, my) ? 'move' : 'crosshair';
        if (this._pinDraft) view.draw();
        return;
      }
      if (type === 'down') {
        const hit = this.pinHit(view, mx, my);
        this._pinDrag = { hit, u0: u, v0: v, mx0: mx, my0: my, cx0: view.cx, cy0: view.cy, moved: false, snap: false,
          at0: hit ? hit.pin.at.slice() : null, label0: hit ? hit.pin.label.slice() : null };
        return;
      }
      const d = this._pinDrag;
      if (!d) return;
      if (type === 'move') {
        if (Math.abs(mx - d.mx0) + Math.abs(my - d.my0) > 3) d.moved = true;
        if (!d.moved) return;
        if (d.hit) { // move the note's box or its point, in the view's plane
          if (!d.snap) { this.pinSnapshot(); d.snap = true; }
          const key = d.hit.part === 'anchor' ? 'at' : 'label', p0 = key === 'at' ? d.at0 : d.label0, along = alongOf(view, p0);
          const a = viewPoint(this, view, d.u0, d.v0, along), b = viewPoint(this, view, u, v, along);
          d.hit.pin[key] = p0.map((x, i) => x + b[i] - a[i]);
          this.requestRender();
        } else { // a drag on the image pans, as elsewhere
          view.cx = d.cx0 - (mx - d.mx0) / view.zoom; view.cy = d.cy0 - (my - d.my0) / view.zoom; view.fitted = false;
          view.draw(); this.syncOrtho(view);
        }
        return;
      }
      // up
      this._pinDrag = null;
      if (d.moved) { if (d.hit) this.pinChanged(); return; }
      if (d.hit) { // a click on a note selects it; a second one on its box (a double-click) edits its text
        const again = this._pinLast && this._pinLast.id === d.hit.pin.id && e.timeStamp - this._pinLast.t < 450;
        this._pinLast = { id: d.hit.pin.id, t: e.timeStamp };
        this._pinSel = d.hit.pin.id; this._pinDraft = null;
        if (again && d.hit.part === 'label') this.pinEdit(d.hit.pin, view, false);
        this.ui.refreshNuclei(); this.requestRender();
        return;
      }
      const [iw, ih] = view.imgDims();
      if (u < 0 || v < 0 || u > iw || v > ih) return;
      if (!this._pinDraft) { // the point the note is about
        this._pinSel = null;
        this._pinDraft = { view, at: this.pinAnchorAt(view, u, v) };
        this.requestRender();
        return;
      }
      // where its text goes: in the plane of the view, as deep as its point
      const dr = this._pinDraft;
      this._pinDraft = null;
      const at = dr.at, label = viewPoint(this, view, u, v, alongOf(view, at));
      const N = this.nucState();
      this.pinSnapshot();
      const pin = { id: N.nextPin = (N.nextPin || 0) + 1, at, label, text: '' };
      N.pins.push(pin);
      this._pinSel = pin.id;
      this.requestRender();
      this.pinEdit(pin, view, true);
    },
    /** Keys while the Notes tool is on (app.js): Esc, Delete, Ctrl+Z. True when used. */
    pinKey(e) {
      const k = e.key;
      if (k === 'Escape') {
        if (this._pinDraft) { this._pinDraft = null; this.requestRender(); return true; }
        if (this._pinSel != null) { this._pinSel = null; this.ui.refreshNuclei(); this.requestRender(); return true; }
        this.pinToolToggle(false); return true;
      }
      if ((k === 'Delete' || k === 'Backspace') && this._pinSel != null) { e.preventDefault(); this.pinDelete(this._pinSel); return true; }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); this.pinUndo(); return true; }
      return false;
    },
    pinDelete(id) {
      const N = this._nuc;
      if (!N || !N.pins.some((p) => p.id === id)) return;
      this.pinSnapshot();
      N.pins = N.pins.filter((p) => p.id !== id);
      if (this._pinSel === id) this._pinSel = null;
      this.pinChanged();
      this.toast('Note deleted — Ctrl+Z (with Place notes on) brings it back');
    },
    /** Select a note from the list and show its point: the slices go to it (and the views centre on it). */
    pinGoTo(id) {
      const N = this._nuc, pin = N && N.pins.find((p) => p.id === id);
      if (!pin) return;
      this._pinSel = id;
      const [sx, sy, sz] = this.spacing, [W, H, D] = this.dims;
      this.cursor = [clamp(Math.round(pin.at[0] / sx), 0, W - 1), clamp(Math.round(pin.at[1] / sy), 0, H - 1), clamp(Math.round(pin.at[2] / sz), 0, D - 1)];
      for (const v of Object.values(this.sliceViews || {})) {
        if (!v.zoom) continue;
        const [pu, pv] = v.axis === 'xy' ? [pin.at[0], pin.at[1]] : v.axis === 'xz' ? [pin.at[0], pin.at[2]] : [pin.at[2], pin.at[1]];
        const [qx, qy] = v.pxSize(), [iw, ih] = v.imgDims();
        // only where it is out of sight: a view that shows it stays as it is
        const [X, Y] = screenOf(this, v, pin.at), w = v.host.clientWidth, h = v.host.clientHeight;
        if (X < 20 || Y < 20 || X > w - 20 || Y > h - 20) { v.cx = clamp(pu + qx / 2, 0, iw * qx); v.cy = clamp(pv + qy / 2, 0, ih * qy); v.fitted = false; }
      }
      this.cursorChanged();
      this.ui.refreshNuclei(); this.requestRender();
    },
    /** Edit a note's text in a box over the view, at its label. Enter keeps it (Shift+Enter: a new line), Esc does not. */
    pinEdit(pin, view, isNew) {
      this.pinCloseEditor(true);
      const [X, Y] = screenOf(this, view, pin.label), w = Math.min(BOX_W + 40, view.host.clientWidth - 8);
      const ta = document.createElement('textarea');
      ta.className = 'pin-editor'; ta.rows = 3; ta.value = pin.text || ''; ta.placeholder = 'Note… (Enter keeps it, Esc cancels)';
      ta.setAttribute('aria-label', 'Note text');
      Object.assign(ta.style, { position: 'absolute', zIndex: 6, width: w + 'px', left: clamp(X - w / 2, 4, Math.max(4, view.host.clientWidth - w - 4)) + 'px',
        top: clamp(Y - 30, 4, Math.max(4, view.host.clientHeight - 80)) + 'px', background: 'var(--ctl)', color: 'var(--text)', font: FONT });
      view.host.appendChild(ta);
      const ed = { ta, pin, isNew, done: false };
      ed.finish = (keep) => {
        if (ed.done) return;
        ed.done = true;
        ta.remove();
        if (this._pinEditor === ed) this._pinEditor = null;
        const N = this._nuc, text = ta.value.replace(/\s+$/, '');
        if (!N || !N.pins.includes(pin)) return;
        if (isNew && (!keep || !text.trim())) { N.pins = N.pins.filter((p) => p !== pin); N.pinUndo.pop(); if (this._pinSel === pin.id) this._pinSel = null; this.requestRender(); return; }
        if (keep && text !== pin.text) { if (!isNew) this.pinSnapshot(); pin.text = text; }
        if (keep || isNew) this.pinChanged(); else this.requestRender();
      };
      ta.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ed.finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); ed.finish(false); }
      });
      ta.addEventListener('blur', () => ed.finish(true));
      ta.addEventListener('pointerdown', (e) => e.stopPropagation());
      this._pinEditor = ed;
      setTimeout(() => ta.focus(), 0);
    },
    pinCloseEditor(keep) { if (this._pinEditor) this._pinEditor.finish(keep); },
  });

  // the Notes tool goes off when another tool comes on
  const wrap2 = (proto, name, fn) => { const orig = proto[name]; proto[name] = function (...a) { return fn.call(this, orig, ...a); }; };
  wrap2(UI.prototype, 'toggleTraceEdit', function (orig, ...a) { if (this.app.tool === 'notes') { this.app.pinCloseEditor(true); this.app.tool = null; this.app._pinDraft = null; } return orig.apply(this, a); });
  wrap2(UI.prototype, 'syncTool', function (orig, ...a) { const r = orig.apply(this, a); document.body.classList.toggle('tool-notes', this.app.tool === 'notes'); return r; });
  wrap2(App.prototype, 'setVolume', function (orig, ...a) { this.pinCloseEditor(false); this._pinDraft = null; this._pinSel = null; if (this.tool === 'notes') this.tool = null; return orig.apply(this, a); });
})();

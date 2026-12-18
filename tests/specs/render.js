/* The 3D view's graphics memory (2026-12-18): the Render tab's 3D resolution, a graphics chip that runs out, and one
   that resets. A full chip is simulated by making the WebGL context report OUT_OF_MEMORY above a size; a reset by the
   WEBGL_lose_context extension. */
describe('3D resolution and graphics memory', () => {
  const budgetSelect = (doc) => [...doc.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'full'));
  const pick = async (ctx, v) => { const s = budgetSelect(ctx.doc); s.value = v; s.dispatchEvent(new ctx.win.Event('change')); await ctx.sleep(150); };
  const start = async (ctx) => {
    if (!ctx.app.renderer) ctx.skip('no WebGL2 in this browser');
    await ctx.demo('sparse');
    ctx.app.ui.showTab('render');
    await ctx.frames();
  };
  const texDims = (app) => app.layers.map((L) => L.gpu && L.gpu.dims.join('×')).join(' ');

  it('falls back to a smaller 3D volume when the graphics chip runs out of memory', async (ctx) => {
    const { app } = ctx;
    await start(ctx);
    const [W, H, D] = app.dims;
    const gl = app.renderer.gl, real = { getError: gl.getError.bind(gl), texImage3D: gl.texImage3D.bind(gl), texStorage3D: gl.texStorage3D.bind(gl) };
    const LIMIT = Math.floor(W * H * D / 3);   // the full volume does not fit; half the voxels per side does
    let last = 0;
    gl.texImage3D = (...a) => { last = a[3] * a[4] * a[5]; return real.texImage3D(...a); };
    gl.texStorage3D = (...a) => { last = a[2] * a[3] * a[4]; return real.texStorage3D(...a); };
    gl.getError = () => { const e = real.getError(); if (e) return e; if (last > LIMIT) { last = 0; return gl.OUT_OF_MEMORY; } return gl.NO_ERROR; };
    try {
      await pick(ctx, 'full');
      const L = app.layers.find((q) => q.gpu);
      expect(L.gpu.factor[0], 'downsampled in XY').toBeGreaterThan(1);
      expect(L.gpu.dims[0] * L.gpu.dims[1] * L.gpu.dims[2], 'voxels on the chip').toBeLessThanOrEqual(LIMIT);
      expect(ctx.toast()).toMatch(/ran out of memory/);
      expect(app.ui.gpuInfo.textContent).toMatch(/as much as the graphics chip held/);
    } finally { delete gl.getError; delete gl.texImage3D; delete gl.texStorage3D; }
    await pick(ctx, 'auto');
    expect(app.gpuCap, 'choosing a setting again forgets the limit').toBe(0);
    expect(texDims(app), 'back at full size').toBe([W, H, D].join('×'));
  });

  it('asks before a setting that needs much more graphics memory: Keep leaves it, Use switches', async (ctx) => {
    const { app, doc } = ctx;
    await start(ctx);
    // the demo is small: pretend Auto is far smaller than Full, and the warning threshold low
    app.budgetVoxels = function (b = this.rs.budget) { return { auto: 2e5, full: 4e9, fast: 5e4 }[b] || 2e5; };
    app.gpuWarnBytes = 1e5;
    app.reuploadAll();                 // Auto (the setting already chosen) at its new, small size
    await ctx.frames();
    const small = texDims(app);
    expect(small, 'Auto is downsampled now').not.toBe(app.dims.join('×'));
    await pick(ctx, 'full');
    const m = await ctx.until(() => ctx.modal(), { what: 'the warning' });
    expect(m.text).toMatch(/needs .* of graphics memory/);
    expect(app.rs.budget, 'nothing changed while asking').toBe('auto');
    await ctx.modalClick(/^Keep/);
    expect(budgetSelect(doc).value, 'the menu goes back').toBe('auto');
    expect(texDims(app)).toBe(small);
    await pick(ctx, 'full');
    await ctx.modalClick(/^Use/);
    await ctx.until(() => app.rs.budget === 'full' && texDims(app) !== small, { what: 'the switch' });
    expect(texDims(app)).toBe(app.dims.join('×'));
  });

  it('restarts the 3D view a step lower when the graphics chip resets', async (ctx) => {
    const { app, doc, win } = ctx;
    await start(ctx);
    ctx.allowErrors(/graphics chip reset/);
    await pick(ctx, 'full');
    const ext = app.renderer.gl.getExtension('WEBGL_lose_context');
    if (!ext) ctx.skip('WEBGL_lose_context is not available');
    const old = app.renderer;
    ext.loseContext();
    await ctx.until(() => app.glLost, { what: 'the lost context' });
    expect(app.rs.budget, 'one step down').toBe('auto');
    expect(budgetSelect(doc).value).toBe('auto');
    expect((doc.getElementById('glLost') || {}).textContent || '').toMatch(/graphics chip reset/);
    ext.restoreContext();
    await ctx.until(() => !app.glLost && app.renderer !== old, { what: 'the restored context' });
    await ctx.frames(4);
    expect(app.renderer.camera, 'same camera').toBe(old.camera);
    expect(!!doc.getElementById('glLost'), 'notice gone').toBe(false);
    expect(app.layers.every((L) => L.gpu), 'every layer back on the chip').toBe(true);
    // it draws again
    app.setView('3d'); app.requestRender('3d'); await ctx.frames(4);
    const gl = app.renderer.gl, px = new Uint8Array(4 * 64 * 64);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(Math.floor(gl.canvas.width / 2) - 32, Math.floor(gl.canvas.height / 2) - 32, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);
    expect(Math.max(...px.filter((_, i) => i % 4 !== 3)), 'brightest pixel after the restart').toBeGreaterThan(40);
    expect(win.document.getElementById('status').textContent).toMatch(/restarted/);
  });

  it('a reset in the middle of an upload is not taken for a full chip', async (ctx) => {
    const { app } = ctx;
    await start(ctx);
    ctx.allowErrors(/graphics chip reset/);
    const gl = app.renderer.gl, ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) ctx.skip('WEBGL_lose_context is not available');
    const real = gl.texImage3D.bind(gl), realS = gl.texStorage3D.bind(gl);
    gl.texImage3D = (...a) => { ext.loseContext(); return real(...a); };
    gl.texStorage3D = (...a) => { ext.loseContext(); return realS(...a); };
    await pick(ctx, 'full');
    await ctx.until(() => app.glLost, { what: 'the lost context' });
    expect(app.gpuCap, 'no limit learned from a reset').toBe(0);
    expect(ctx.errors().filter((e) => /upload failed/.test(e)), 'upload errors').toEqual([]);
    delete gl.texImage3D; delete gl.texStorage3D;
    ext.restoreContext();
    await ctx.until(() => !app.glLost, { what: 'the restored context' });
    expect(app.layers.every((L) => L.gpu)).toBe(true);
  });
});

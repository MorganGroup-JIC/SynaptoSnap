/* Starting up, the demo volumes, views and tabs. */
describe('Start-up and views', () => {
  it('starts without errors and shows its version', async (ctx) => {
    const { app, doc, win } = ctx;
    expect(doc.getElementById('appVer').textContent, 'version label').toBe('v' + win.eval('APP_VERSION'));
    expect(app.dims, 'no image yet').toBe(null);
    expect(app.layers.length).toBe(0);
    expect(ctx.status()).toMatch(/Open a \.czi file/);
  });

  for (const [label, re, check] of [
    ['dense pachytene', /Dense pachytene/, (app) => { expect(app.scTruth.curves.length, 'SCs').toBe(4); }],
    ['sparse pachytene', /Sparse pachytene/, (app) => { expect(app.scTruth.curves.length, 'SCs').toBe(4); }],
    ['Turing pattern', /Turing pattern/, (app) => { expect(app.layers.length, 'layers').toBeGreaterThanOrEqual(1); }],
  ]) {
    it(`opens the ${label} demo from the Demo volume dialog`, async (ctx) => {
      const { app } = ctx;
      ctx.button(/^Demo volume$/);
      await ctx.modalClick(re);
      await ctx.until(() => app.dims && app.layers.length, { what: 'the demo' });
      await ctx.frames(3);
      check(app);
      expect(app.dims.length).toBe(3);
      for (const L of app.layers) {
        expect(L.data.length, L.name + ' voxels').toBe(app.dims[0] * app.dims[1] * app.dims[2]);
        expect(L.range[1], L.name + ' range').toBeGreaterThan(L.range[0]);
      }
      expect(app.spacing.every((s) => s > 0), 'voxel size').toBe(true);
    });
  }

  it('switches between 3D, Slice and Ortho, and draws each', async (ctx) => {
    const { app, doc } = ctx;
    await ctx.demo('sparse');
    for (const [title, view] of [[/^Single XY slice/, 'xy'], [/^Orthogonal/, 'ortho'], [/^3D rendering/, '3d']]) {
      const b = [...doc.querySelectorAll('header button, #topbar button, button')].find((x) => title.test(x.title || ''));
      expect(!!b, 'button for ' + view).toBe(true);
      b.click();
      await ctx.frames(3);
      expect(app.view).toBe(view);
    }
    // the XY slice canvas has the image on it
    app.setView('xy'); await ctx.frames(3);
    const c = app.sliceViews.xy.canvas, g = c.getContext('2d'), px = g.getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < px.length; i += 4 * 97) if (px[i] + px[i + 1] + px[i + 2] > 60) lit++;
    expect(lit, 'bright pixels in the XY view').toBeGreaterThan(20);
  });

  it('draws the volume in 3D', async (ctx) => {
    const { app } = ctx;
    if (!app.renderer) ctx.skip('no WebGL2 in this browser');
    await ctx.demo('sparse');
    app.setView('3d'); app.requestRender('3d');
    await ctx.frames(4);
    const gl = app.renderer.gl, cv = gl.canvas, px = new Uint8Array(4 * 64 * 64);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(Math.floor(cv.width / 2) - 32, Math.floor(cv.height / 2) - 32, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let mx = 0;
    for (let i = 0; i < px.length; i += 4) mx = Math.max(mx, px[i], px[i + 1], px[i + 2]);
    expect(mx, 'brightest pixel in the middle of the 3D view').toBeGreaterThan(40);
  });

  it('builds every side-panel tab without errors', async (ctx) => {
    const { app, doc } = ctx;
    await ctx.demo('sparse');
    const tabs = [...doc.querySelectorAll('#right .tabs button')];
    expect(tabs.map((b) => b.textContent.trim()).join(' ')).toBe('Render Process Analyze I/O');
    for (const b of [...tabs.slice(1), tabs[0]]) {
      b.click();
      await ctx.frames(2);
      const page = doc.getElementById('tab-' + b.dataset.tab);
      expect(!!page && !page.hidden, b.textContent + ' tab shown').toBe(true);
      expect(page.querySelectorAll('button, input, select').length, b.textContent + ' tab controls').toBeGreaterThan(2);
    }
    expect(app.view, 'tabs do not change the view').toBe('3d');
  });
});

/* CZI files: the exporter and the reader against each other. A CZI is made from a demo volume in memory, opened
   through the app's own open path (header in the worker, planes decoded in the worker pool), and compared voxel by
   voxel with what it was made from. */
describe('CZI files', () => {
  const snapshot = (app) => app.layers.filter((L) => L.kind === 'intensity').map((L) => ({ name: L.name, dtype: L.dtype, data: L.data.slice() }));
  const reopen = async (ctx, blob, name = 'roundtrip.czi') => {
    const { app, win } = ctx, was = app.vol;
    await ctx.open(name, new win.File([blob], name));
    await ctx.until(() => app.vol && app.vol !== was && app.layers.length, { timeout: 30000, what: name + ' to open' });
    await ctx.frames(2);
  };
  const sameVoxels = (a, b, label) => {
    expect(b.length, label + ' voxel count').toBe(a.length);
    let bad = -1;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { bad = i; break; }
    expect(bad, label + (bad >= 0 ? ` first differing voxel (${a[bad]} → ${b[bad]})` : '')).toBe(-1);
  };

  it('opens a 16-bit export with the same voxels, voxel size and channel names', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('dense');
    const before = snapshot(app), sp = app.spacing.slice(), dims = app.dims.slice();
    const blob = app.buildCZIBlob({ layers: app.layers.filter((L) => L.kind === 'intensity'), region: 'all', pixelType: 'Gray16', values: 'raw' });
    expect(blob.size, 'file size').toBeGreaterThan(dims[0] * dims[1] * dims[2] * 2);
    await reopen(ctx, blob);
    expect(app.dims).toEqual(dims);
    app.spacing.forEach((s, i) => expect(s, 'voxel size ' + 'xyz'[i]).toBeCloseTo(sp[i], 1e-9));
    for (const b of before) {
      const L = app.layers.find((q) => q.name === b.name);
      expect(!!L, 'channel ' + b.name).toBe(true);
      expect(L.dtype).toBe('uint16');
      sameVoxels(b.data, L.data, b.name);
    }
  });

  it('opens a 32-bit float export with the same values', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('sparse');
    const before = snapshot(app);
    await reopen(ctx, app.buildCZIBlob({ layers: app.layers.filter((L) => L.kind === 'intensity'), region: 'all', pixelType: 'Gray32Float', values: 'raw' }));
    for (const b of before) {
      const L = app.layers.find((q) => q.name === b.name);
      expect(L.dtype).toBe('float32');
      sameVoxels(Float32Array.from(b.data), L.data, b.name);
    }
  });

  it('exports only the clipping box, at the box\'s place in the image', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('sparse');
    const [W, H, D] = app.dims, src = app.layers.find((L) => L.kind === 'intensity').data.slice();
    app.rs.box = [0.25, 0.2, 0.3, 0.75, 0.6, 0.8];
    const x0 = Math.floor(0.25 * W), y0 = Math.floor(0.2 * H), z0 = Math.floor(0.3 * D);
    const w = Math.ceil(0.75 * W) - x0, h = Math.ceil(0.6 * H) - y0, d = Math.ceil(0.8 * D) - z0;
    await reopen(ctx, app.buildCZIBlob({ layers: app.layers.filter((L) => L.kind === 'intensity'), region: 'box', pixelType: 'Gray16', values: 'raw' }), 'box.czi');
    expect(app.dims).toEqual([w, h, d]);
    const out = app.layers.find((L) => L.kind === 'intensity').data;
    let bad = 0;
    for (let z = 0; z < d; z += 3) for (let y = 0; y < h; y += 5) for (let x = 0; x < w; x += 5) if (out[(z * h + y) * w + x] !== src[((z + z0) * H + y + y0) * W + x + x0]) bad++;
    expect(bad, 'voxels that moved').toBe(0);
  });

  it('refuses a file that is not a CZI, with a message', async (ctx) => {
    const { app } = ctx;
    ctx.allowErrors(/./);
    await ctx.open('not-an-image.czi', 'this is not a CZI file at all, just some text');
    await ctx.sleep(300);
    expect(app.dims, 'nothing opened').toBe(null);
    expect(ctx.errors().length + (/could not|not a|error|invalid/i.test(ctx.toast() + ctx.status()) ? 1 : 0), 'an error was shown').toBeGreaterThan(0);
  });
});

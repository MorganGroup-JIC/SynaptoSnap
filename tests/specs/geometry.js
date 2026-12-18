/* The image's geometry: a new voxel size, and cropping to the clipping box. */
describe('Voxel size and cropping', () => {
  it('keeps a trace on the same voxels when the voxel size is changed in File info', async (ctx) => {
    const { app, doc } = ctx, truth = await ctx.demo('sparse');
    await ctx.startTracing();
    await ctx.drawChromosome(1, truth.curves[0].pts, [0.1, 0.2, 0.3]);
    const t = app.trace, sp0 = app.spacing.slice();
    const vox = () => Object.values(t.nodes).map((p) => p.map((v, i) => Math.round(v / app.spacing[i])).join(',')).sort().join(' ');
    const len = () => t.edges.reduce((s, e) => s + (e ? ctx.len(e.pts) : 0), 0);
    const v0 = vox(), l0 = len();
    // the File info panel's voxel size boxes and Apply (looked up each time: the panel is rebuilt as things change)
    const setVoxel = async (vals) => {
      let row = doc.querySelector('.vox-row');
      for (let d = row.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;   // unfold File info
      await ctx.frames();
      row = doc.querySelector('.vox-row');
      const inputs = [...row.querySelectorAll('input')];
      expect(inputs.length, 'x, y and z boxes').toBe(3);
      inputs.forEach((inp, i) => { inp.value = String(vals[i]); });
      ctx.button(/^Apply$/, row);
      await ctx.frames();
    };
    const sp1 = [sp0[0] * 1.25, sp0[1] * 1.25, sp0[2] * 1.6];
    await setVoxel(sp1);
    app.spacing.forEach((s, i) => expect(s, 'voxel size ' + 'xyz'[i]).toBeCloseTo(sp1[i], 1e-9));
    expect(vox(), 'trace nodes on the same voxels').toBe(v0);
    expect(len(), 'length grew with the voxel size').toBeGreaterThan(l0 * 1.2);
    // and back
    await setVoxel(sp0);
    expect(vox()).toBe(v0);
    expect(len()).toBeCloseTo(l0, 1e-6);
  });

  it('crops every layer to the clipping box', async (ctx) => {
    const { app } = ctx;
    await ctx.demo('turing');
    const [W, H, D] = app.dims, before = app.layers.map((L) => L.data.slice());
    app.rs.box = [0.1, 0.2, 0.25, 0.6, 0.9, 0.75];
    app.boxChanged();
    const r = app.roiBox();
    app.cropToBox();
    await ctx.frames();
    expect(app.dims).toEqual([r.w, r.h, r.d]);
    app.layers.forEach((L, j) => {
      expect(L.data.length).toBe(r.w * r.h * r.d);
      let bad = 0;
      for (let z = 0; z < r.d; z += 2) for (let y = 0; y < r.h; y += 3) for (let x = 0; x < r.w; x += 3) if (L.data[(z * r.h + y) * r.w + x] !== before[j][((z + r.z0) * H + y + r.y0) * W + x + r.x0]) bad++;
      expect(bad, L.name + ' voxels moved').toBe(0);
    });
    expect(app.rs.box, 'the box is the whole image now').toEqual([0, 0, 0, 1, 1, 1]);
  });
});

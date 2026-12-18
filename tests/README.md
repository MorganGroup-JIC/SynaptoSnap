# SynaptoSnap integration tests

These tests drive the real app the way a person does: clicks on the views, buttons and table rows, key presses, files opened and saved. They check that new features don't break old ones. Each test starts from a fresh copy of the app and uses the app's own demo volumes, so no image files are needed.

## Running them

**From the command line:**

```powershell
powershell -ExecutionPolicy Bypass -File tools\test.ps1
```

The script serves the app on this computer only, runs every test in a hidden (headless) Edge window, and prints each result as it comes in. Microsoft Edge comes with Windows, and Chrome works too.

- **Exit code:** 0 when every test passed, 1 when any failed or the run timed out, 2 when the tests could not run at all.
- **Time:** a full run takes a little over a minute.

Options:

| Option | What it does |
|---|---|
| `-Grep "join\|CZI"` | Runs only the tests whose area or name contains one of these words (separated by `\|`). |
| `-Quick` | Leaves out the slow tests. |
| `-Open` | Opens the test page in a normal browser window, so you can watch the app being driven. The server keeps running until Ctrl+C. |
| `-Out results.json` | Keeps the full results. |

**In a browser:** run `tools\test.ps1 -Open`, or open `tests/index.html` from any local server that serves this folder.
- *Run all* runs every test; type in the box and click *Run matching* for a few.
- The app being tested shows on the right. Each result shows on the left, with its error and any measured values.

**On GitHub:** `.github/workflows/tests.yml` runs every test for each pull request and each change to `main`, in headless Edge on Windows.
- A failing test marks the pull request's check as failed.
- The full results are kept with each run, under *Artifacts*.

## What is tested

| Area (file in `specs/`) | What it checks |
|---|---|
| Start-up and views (`boot.js`) | The app starts without errors, and each demo opens from its dialog. 3D, Slice and Ortho switch and draw, and every side-panel tab builds. |
| CZI files (`czi.js`) | A CZI exported from a demo (16-bit, float, or the clipping box only) opens through the normal open path with the same voxels, voxel size and channel names. A file that isn't a CZI is refused. |
| Traces files (`traces-io.js`) | A hand trace with split axes and a picked colour is saved through the I/O tab and opened again unchanged. Also checked: the homologues file and the Homologue paths CSV, the forgiving joins and loose-end notes when opening a file, and a file made on another voxel size. |
| Homologues (`homologues.js`) | The reported partner-swap cases, drawn either way round, give no two homologues one colour. 60 random partner-switch networks give the right homologues, also after saving and opening again. The label matching is checked against brute force. |
| Editing traces (`editing.js`) | Drawing along the image, and Backspace. Eight join cases: the result always takes the active chromosome's number. Also: Ctrl+Z, Shift+click joins at junctions, the active row following clicks, the loop dialog (*Undo* and *Keep it*), and Delete with renumbering and undo. Edit mode, Esc and the tools must leave the view as it is. |
| Automatic tracing (`auto-trace.js`) | The tracer on the sparse and dense demos, scored against the curves the demos were made from: how much of each chromosome is traced, how much of the trace is real, and whether each chromosome gets its own number. Also an automatic trace saved and opened again. |
| 3D resolution (`render.js`) | A graphics chip that runs out of memory (simulated) makes the 3D view fall back to a size that fits. The warning before a big setting, and a reset of the chip with the restart that follows. |
| Voxel size and cropping (`geometry.js`) | A new voxel size in File info keeps the trace on its voxels. Cropping to the clipping box keeps every voxel in place. |
| Several nuclei (`nuclei.js`) | Each nucleus keeps its own trace when you switch between them, and the clipping box follows. The regions file (names, boxes, notes) is exported and imported again. |

The automatic tracing tests set a floor just under what the tracer scores today. Each run prints the scores next to the test. If the tracer improves, raise the thresholds in `specs/auto-trace.js` so a later change can't quietly undo the gain.

## Writing a test

Add an `it()` to the spec file for its area, or a new file in `specs/` with a `<script>` line in `index.html`:

```js
describe('Editing traces', () => {
  it('joins two chromosomes into the active one', async (ctx) => {
    const truth = await ctx.demo('sparse');      // a demo nucleus; its ground truth comes back
    await ctx.startTracing();                     // ✎ on, XY view
    const P = truth.curves.map((c) => c.pts);
    await ctx.drawChromosome(1, P[0], [0.1, 0.2, 0.3]);   // clicks at these fractions along curve 0
    expect(ctx.chromosomes()).toBe('1');
  });
});
```

A test fails when an `expect()` fails, when it takes longer than its timeout (60 s unless the test sets another), or when the app reports an error. An error counts if the app throws, rejects a promise without handling it, or calls `console.error` or `app.error`. Declare an expected error with `ctx.allowErrors(/pattern/)`.

### What a test gets in `ctx`

**The app**

- `ctx.app`: the app.
- `ctx.win`, `ctx.doc`: its window and document, in a frame of its own.

**Data**

- `ctx.demo('sparse' | 'dense' | 'turing')`: makes a demo volume with a fixed seed, and returns its ground truth.
- `ctx.open(name, text or File)`: opens a file through the app's own open path, as a drop or the Open button would.
- `ctx.saved`: what the app saved, as `{ name, blob }`. The browser's save dialog is replaced, so nothing is written to disk.
- `ctx.savedText(i)`: the text of a saved file, unzipped if it was gzipped.
- `ctx.tracesXml(paths)`: builds a `.traces` file for this image.
- `ctx.densify(points)`: fills in points along a polyline, for `tracesXml`.

**Clicks and keys**

- `ctx.startTracing()`: switches ✎ editing on, in the XY view.
- `ctx.click(p, { shift, alt, ctrl, slice })`: a real mouse click at µm point `p` in the XY view. `slice: true` first shows the slice `p` lies in.
- `ctx.clickNode(n)`: a click on a node of the trace.
- `ctx.drawChromosome(k, curve, fractions)`: draws chromosome `k` by clicks along a curve, then finishes it.
- `ctx.rowClick(k)`: clicks chromosome `k`'s row in the trace table (its lane number inside a multivalent's row).
- `ctx.key('f', { shiftKey, ctrlKey })`: a key press.
- `ctx.button(/text/, root)`: clicks a visible button, found by its text, label or tooltip.
- `ctx.modal()`: the open dialog.
- `ctx.modalClick(/Keep it/)`: clicks a button in the open dialog.

**Reading the result**

- `ctx.chromosomes()`: the chromosome numbers that have segments, as `"1,2"`.
- `ctx.activeRow()`: the chromosome marked ✎ in the table.
- `ctx.endNear(k, curve, f)`: the end of chromosome `k`'s trace nearest fraction `f` along the curve.
- `ctx.along(curve, f)`, `ctx.len(curve)`: a point along a curve, and its length.
- `ctx.toast()`, `ctx.status()`: the message on screen, and the status line.

**Waiting and recording**

- `ctx.until(fn, { timeout, what })`: waits until `fn()` returns something truthy.
- `ctx.frames(n)`: waits for `n` drawn frames.
- `ctx.sleep(ms)`: waits `ms` milliseconds.
- `ctx.note('…')`: records a measured value; it shows under the test.
- `ctx.skip('why')`: skips the test, for example when there is no WebGL.

### How the app is opened for testing

The app is opened as `index.html?test`. In that mode it records its own errors for the runner from its first line on, and it registers no service worker, so a cached copy can never stand in for the files being tested. Each test gets a new frame with empty local storage, so settings saved in one test don't carry over to the next.

# SynaptoSnap: technical notes

How SynaptoSnap works, how well its tracing does on test and real nuclei, and how it was tested. Instructions for using the app are in the [README](../README.md).

## Source files

```
index.html                 layout & styles
icon.svg, icon.ico         app icon: vector drawing, and a Windows .ico with every size
icons/                     app icon as PNGs, each drawn for its size (tab, header, taskbar, installed app)
tools/make-icons.html      draws all the icon files from one design (open it in a browser and save the files)
fonts/                     the house font, bundled so the app works offline: Lato Light and Regular (Latin subsets
                           from Fontsource 5.1.0, SIL OFL 1.1)
manifest.webmanifest       makes the app installable when served over https (GitHub Pages)
sw.js                      offline copy of the app for the online / installed version
tools/launch.ps1           started by SynaptoSnap.bat: serves the app to this computer only, opens or installs it
.nojekyll                  tells GitHub Pages to serve the files unchanged
js/layout.js               resizable / hideable side panels, Ortho pane splitters
js/version.js              app version (date-based)
SynaptoSnap.bat            launcher (Edge app window)
js/czi.js                  CZI reader / writer and metadata
js/processing.js           filters, segmentation, measurements, FFT (runs in a Web Worker)
js/tracing.js              3D skeletonisation, skeleton graph, chromosome tracing solver
js/tracer-ui.js            tracing results panel, overlays, manual correction
js/tracepath.js            click-to-click path search through the image (Trace tool)
js/traces-io.js            SNT (Fiji) .traces import and export
js/nuclei.js               several nuclei in one image: channel labels (the chips in Layers), nucleus proposals, regions (one trace each)
js/loader.js               loading animation while a .czi is decoded (HEI10 coarsening)
js/renderer.js             WebGL2 volume ray-marcher and camera
js/slices.js               2D slice compositing and views
js/depth.js                depth context in the slices: ghosts of nearby planes, depth-coloured max projection
js/ops.js                  processing catalogue (parameters, defaults, help text)
js/ui.js, js/app.js        interface and application state
js/exporter.js             CZI export, snapshots, video, line profiles
js/demo.js                 synthetic demo volumes (sparse pachytene, Turing pattern)
js/demo-dense.js           dense SIM-like pachytene nucleus with ground truth
js/colormaps.js            colour maps
js/vendor/fzstd.js         zstd decoder (MIT, © Arjun Barrett)
tests/index.html           integration tests: the runner page (tests/README.md)
tests/harness.js           the test runner: a fresh app per test, real pointer events, saved files caught
tests/specs/*.js           the tests, one file per area
tools/test.ps1             runs the tests in headless Edge from the command line (exit code 0 = all passed)
.github/workflows/tests.yml  runs them on GitHub for every pull request
```

## Versions

- **App version:** date-based, `YYYY.MM.DD`, with `.1`, `.2` … for further releases on the same day (first: 2026.11.26). It is shown in the header; hover over it for the tracing engine version too. It is set in `js/version.js`, and each release is tagged in git as `v` + the version, e.g. `v2026.11.26`.
- **Tracing engine version:** separate, date + letter (e.g. `2026-11-24f`), in `js/tracing.js`. It changes only when tracing results would change. Every trace stores the version it was made with, and the trace panel warns when a trace comes from an older engine.
- **Between releases:** git commits record every change.
- **Name:** the app was called CZI Volume Studio until 2026-11-26, when it was renamed SynaptoSnap. Panel sizes saved under the old name are carried over.

## Launcher, installing and GitHub Pages

`SynaptoSnap.bat` runs `tools/launch.ps1`. That script serves the app's own files to this computer only, at `http://localhost:47321/`, and opens SynaptoSnap in Edge. Nothing else can reach it, and it never serves the microscopy data in the folder. It stops by itself after 15 minutes without requests.

- **The first time,** SynaptoSnap opens in an Edge tab. Click **Install app** in its header (or the install icon in Edge's address bar). From then on it has its own window, a Start-menu entry, and a sharp taskbar icon made from the exact-size images in `icons/`. Right-click the taskbar icon to pin it.
- **After that,** `SynaptoSnap.bat` opens the installed app. The installed app also starts on its own (Start menu or taskbar) without the launcher, from its offline copy (`sw.js`). Start it through `SynaptoSnap.bat` to pick up a new version from this folder.
- **Why:** Edge gives an app window that is opened but not installed only its 16-pixel tab icon, which Windows enlarges to fill the taskbar button. Opening `index.html` directly still works, with that blurry icon.

**Online (GitHub Pages):** the same files can also be served by GitHub Pages. In the repository's **Settings → Pages**, choose *Deploy from a branch*, `main`, `/ (root)`. The app is at <https://morgangroup-jic.github.io/SynaptoSnap/> (published from `main` since 2026-11-27), where it can be installed the same way and stays up to date with what is pushed. It still runs entirely in the browser (`.czi` files are opened from your disk and never uploaded), but the site itself is public unless the organisation's plan restricts Pages access.

The icon files in `icons/`, `icon.svg` and `icon.ico` are all drawn by `tools/make-icons.html` from one design (a paired chromosome curving into an S on a steel-blue band, with a gold crossover focus, on a slate tile, in the colours of the FociMapper icon); small sizes use simpler versions (no filaments below 56 px, a single bold S below 44 px) so they stay clear.

**Fonts:** everything uses Lato: Regular for text and headings, Light for explanatory paragraphs. Labels drawn on the views (scale bars, axes, nucleus names) use Lato too. The `.woff2` files in `fonts/` are listed in `sw.js` and allowed by `tools/launch.ps1`; a new font file needs adding to both. Characters outside the Latin subset (such as ✓ and ●) fall back to the system font.

**Section explanations:** what a section is for and how to use it is not printed in the panels but attached to the section header with `explain(header, text)` (js/ui.js). A small "i" after the header (`.tip-i`, its letter drawn in CSS so the header's text is unchanged) opens the text in a callout under the header. It opens when the pointer rests on the "i" for about a third of a second (not anywhere on the header: 2026-12-11, requested), when the "i" has keyboard focus, or on a click or Enter on it. A click on the "i" does not open or close the section. Esc, a click elsewhere or scrolling closes it. Status lines, counts and results stay in the panel.

## How the automatic trace works

Choose the **raw image** as input, set **N** (the number of bivalents), and click **Trace chromosomes**. The input defaults to the most line-like channel, which is the SC (ZYP1) channel on the test files; check it says the right channel. The tool then:

1. **Sharpens the image along Z** (*Sharpen along Z first*, on by default since version 2026-11-24b). The axial blur is measured from the data itself, as the width of the sharpest bright Z-profiles (σ ≈ 0.23 µm on the example stack, the same as on the SIM-like test nuclei). Each Z column is then deconvolved with 20 iterations of Richardson–Lucy, using 0.9 × that σ: slightly under-sharpening is safe, over-sharpening adds wrong joins. Tracks stacked 0.3–0.6 µm apart, which the blur merges into one thick ridge with a false junction, come apart. Only the copy used for finding tracks is sharpened; your image is unchanged. *Axial blur σ for sharpening* overrides the measured value. On the example stack this takes about 5 s.
2. **Builds a ridge mask.** It applies tubeness corrected for the Z-elongated PSF at a scale of 1.5 pixels (0.047 µm for these SIM stacks), then thresholds at 1.1 × Otsu. Before version 2026-11-24b the scale was 0.75 × the widefield PSF width (≈ 0.07 µm). That is too coarse for SIM, which resolves about twice as finely: on the test nuclei it merged neighbouring tracks and lost dim stretches. Stacks with pixels of about 0.05 µm or larger (most confocal and widefield data) get the same scale as before. You can also give the tracer a mask you made yourself.
   - *Thin tracks in Z* (off by default) keeps only voxels within about ±0.12 µm of a local intensity peak in their Z column. On the test nuclei it doubled the number of wrong joins without separating stacked tracks; sharpening along Z does that job instead.
3. **Skeletonises** the mask in 3D to 1-voxel centre lines (topology-preserving thinning). Each centre-line point then gets a sub-voxel Z from the ridge-intensity profile in its column, smoothed along the track. Track ends are not snapped to the Z of the junction they meet: snapping made every track dive up or down in its last few points, which was most of the vertical-looking trace length. On the example nucleus, the share of trace length steeper than 45° fell from 19% to 4% after this change, and the over-estimate of track length from 23% to 6%.
4. **Turns the skeleton into a graph and cleans it.** It removes short spurs, fuses the two Y-junctions of an X-crossing into one node, and removes small loops.
5. **Joins the pieces.** Every way of continuing a track, straight through a junction or across a gap, gets a cost. By default (*Keep tracks in their Z layer* = 1.5) the cost is the bend in the xy projection plus a penalty for changing Z level, scaled so that a 0.25 µm level change costs about as much as a 60° bend. Directions and levels are measured on a short stretch of each arm, from 0.5 to 2.5 track widths from the junction. SC tracks curve within a micron, so longer arms point the wrong way. Most junctions in SIM stacks are places where a track in one layer passes over a track in another and the axial blur merges them. A plain 3D bend angle prefers the diagonal from one track down to the other; on the example nucleus it switched layer at 55% of junctions, and the layered model at 0%. Set the option to 0 only for tracks that genuinely wander in Z.
   - **Sparse nuclei (up to ~60 segments):** a branch-and-bound search finds the cheapest set of continuations that gives exactly N linear tracks, with a prior against tracks much shorter than average.
   - **Dense nuclei:** nothing is forced. Each junction gets its locally best arrangement, and gaps are bridged only between tips that are each other's best match. The N longest tracks are numbered as a starting point; you assemble the rest.
   - **Faint-ridge links** (dense nuclei; *Link longer gaps along faint ridges*, on by default since version 2026-11-24c). Ends still free after that may be linked to another free end up to 2.5 max gaps (≈ 1.4 µm) away. At least one of the two must be a tip. The pair is scored on how close the ends are, how well each points at the other, and how well their Z levels agree. It gets a bonus when a faint ridge links them: a path through voxels with at least a quarter of the detection threshold, at most 1.5 × their distance + 0.25 µm long, that never touches another traced track. Links are added best-first while the score is high enough. They are drawn dash-dotted, and the results panel counts them. The score's weights were fitted on SIM-like test nuclei.
   - **Bright-gap links** (dense nuclei; *Link gaps where the image stays bright*, on by default since version 2026-11-24f). A last pass: an end still free may be linked to another free end up to 2.5 max gaps away when the raw image stays bright across the gap and both ends lie at the same depth. The score adds 3.5 × the dimmest point along the straight gap (relative to the dimmer end; each sample is the brightest of 3 × 3 voxels in xy) and subtracts for the Z difference (1.2 per 3 Z steps), the bend at both ends (0.8 at the max bend each) and the distance (0.4 per max gap), with a bonus of 0.6 when both ends are tips. Links scoring above 0 are added best-first. They are drawn dash-dotted like faint-ridge links, and the results panel counts them. The weights were fitted on two hand-traced real nuclei (see *Hand-traced real nuclei* below).
   - **Max bend** is automatic when left blank: 60° for the exact search on sparse nuclei, 75° for dense nuclei (since 2026-11-24f; it was 60° for both). On real SIM data a track that breaks often bends 60–120° at the break.
6. **Labels and measures.** Every mask voxel takes the label of its nearest track. A table shows length, % of total, segments, gaps bridged, number of ends and a status (`ok`, `branched`, `loop`, `2 pieces`).

**Why plain tubeness failed before:** axial blur makes a filament's cross-section 2–3× taller in Z than it is wide, so a standard Hessian sees a sheet. The Hessian shape filter has a *Z elongation* setting that undoes this. It defaults to the PSF ratio for *Filaments / tubes* and to 1 (no correction, the original behaviour) for *Blobs* and *Sheets*.

**Clipping box as region.** Analyze-tab operations (tracing, the suggestions' background trace, spots, measurements, pattern spectrum) run on the clipping box only: the inputs are cropped to the box, and the results are put back in whole-image coordinates (layers pasted into full-size arrays, µm positions and voxel indices shifted by the box corner). Inside the box, a trace of the box matches the whole-image trace (median distance 0.0001 µm on the dense test nucleus). The region card at the top of the Analyze tab (`refreshRoiNote`, 2026-12-16; it was one line of text) has a header (nucleus, *Clipping box* or *Whole image*; *Use whole image*) and a tile per axis: voxel range in bold, size in µm under it, the voxel count in the tile's tooltip. What the region applies to, and that results are in whole-image coordinates, is in its ⓘ.

## Editing: full reference

**Assembling and correcting.** Click **✎** in the tracing toolbar (*Edit traces*). From 3D, the view switches to an XY max projection with the traces overlaid; you can also work in Slice, Ortho or 3D. Ortho shows single slices unless its own Max projection is ticked (beside the view buttons). On slice views, trace parts within ±1.5 µm of the plane (by default, the slider's maximum; it was ±0.15 µm until 2026-12-16) are drawn solid and those further away fade out, so you can see which tracks belong to the slice; *Solid within ± µm* in the tracing panel sets that distance, and only the visible parts can be clicked. Clicks reach parts within ±3 × the setting (solid and faded alike), and a Guide stroke drawn on a single slice stays within ±3 × it in depth; Trace clicks themselves snap within ±0.2 µm of the slice whatever it is. With the 1.5 µm default both reach ±4.5 µm: kept tied on purpose (2026-12-16, decided), so what is drawn is exactly what can be clicked. Choose a click action from the toolbar: **Trace** (the default), **Erase** and **Select**, then **Guide**, plus **Paint** and **Route** when the trace has pieces. Pick a chromosome with a row of the table or a number key. `Esc` first drops a trace being drawn, a half-made route or link, a stroke, or the selection (in Select mode); the next `Esc` leaves Edit mode. Leaving Edit mode also clears the selection.

A **trace** here means one continuous line: for a chromosome, its connected piece (segments and the gap links between them); for unassigned pieces, a run up to the next junction.

**The tracing panel (2026-12-07, requested).**
- **Hand tracing first:** the tracing toolbar heads the section (since 2026-12-16; with no trace, ✎ and Trace start one by hand, `traceStartManual`), and *Open .traces…* is in the I/O tab. The automatic pipeline (its form, with *Trace chromosomes*) is folded in *Automatic tracing* at the bottom, closed by default (a `details.moretools`). It is experimental, as its ⓘ says.
- **Fewer infoboxes:** the nucleus note ("this trace belongs to this nucleus…"), the imported-file note (how paths were numbered by their names, or that each path tree became a chromosome) and the hand-tracing note are gone from the panel. Their content is in the README (Tracing chromosomes; Saving traces › Opening SNT traces). The dense-nucleus note after an automatic trace stays.
- **Highlight from the tables** (`t.hl`, `traceHighlight`, `hlHas`): a click on a chromosome row sets `t.hl = { k, ks }`; on an Axes row, `{ axis, k, edges, unEdges }` (the axis's segments, and its unpaired ones, from `homologs`). Highlighted segments get the selection's white backing in every view, the rows are marked, and the last chromosome clicked becomes the active one. The same row again, or `Esc` (before leaving Edit mode), lets go. Only a row click sets it, not `selectedLabel`, which every edit moves.
  - **Several rows** (2026-12-11, requested): Ctrl/Cmd+click toggles a row in `ks`; Shift+click sets `ks` to the rows from `t.hlAnchor` (the last plain or Ctrl click) to this one, in the table's order (`ui.traceRowOrder`). With more than one, `selectedLabel` is 0: the labels layer can light only one.
  - **Delete only with Edit on** (fixed 2026-12-11, reported): rows could be deleted from with Edit off. Now `Delete` / `Backspace` with `t.hl` calls `traceDeleteHl` only when `app.tool === 'trace'`, in any click mode; otherwise a toast says to switch on ✎ Edit traces.
  - **Deleted rows leave the table** (fixed 2026-12-11, reported): rows 1…`t.n` used to stay as `empty` after their chromosome was deleted. The table hides an empty row whose number is in `t.gone`; since renumbering (below), that is the numbers freed at the top. A row with segments always shows. `t.n` (the expected number, "found / n") is unchanged.
  - **Delete takes whatever is highlighted** (2026-12-11, requested). With Edit on, `Delete` / `Backspace` (`Backspace` only with no trace in progress) runs `traceDeleteLit` first, in any click mode. That deletes:
    - the segment or link in `t.sel`: shown with `[` / `]`, picked in Select mode, or the link or Guide stroke just drawn, which are left selected;
    - in Trace mode, the trace picked to extend (`t.tip.kind === 'trace'`, its `tip.edges`).

    Chromosomes this leaves with no segments are renumbered away (below). With nothing highlighted, `traceDigit(DEL)` behaves as before: the Erase tool, or a hint in Select mode. Select mode's Delete button takes the same path.
  - **Renumbering after a delete** (2026-12-11, requested; `traceCompact`). When `traceDeleteHl` or `traceDeleteLit` leaves chromosomes D with no segments, every number above them moves down to close the gap: `k → k − |{d ∈ D : d < k}|`. Deleting 3 of 8 turns 4–8 into 3–7, and deleting 2 and 4 of 5 turns 3 and 5 into 2 and 3.
    - **Colours stay with the chromosome:** its old colour (picked, or its old number's palette colour) goes in `t.colors` under the new number, wherever it differs from that number's palette colour.
    - **What follows the number:** the edges' numbers, `t.hidden`, `t.gone`, the open rows, the `[` / `]` list and the highlighted label. The Chromosomes layer refills only the edges whose number changed (`traceRefreshLabels` compares numbers per edge).
    - **The freed top numbers** (up to `t.n`) go into `t.gone`, so the table loses as many rows as were deleted.
    - **Active chromosome:** a deleted active one becomes the first free number, the next new chromosome.
    - **Undo:** the undo step stores the colours, hidden set, `t.gone`, active chromosome and highlighted label from before (`renum`, from `traceNumbering`), and `traceUndo` puts them back with the numbers.
    - **Only Delete renumbers.** The Erase tool emptying a chromosome leaves its number (and an empty row), so one can be erased and redrawn without the others moving.
    - **Tested** (sparse demo, automatic trace, chromosome 2 recoloured red, 5 hidden):
      - Deleting row 3: 4 → 3 and 5 → 4, each in its own colour on the lines and in the Chromosomes layer (no voxels left at 5). 2 stayed red, 4 (was 5) stayed hidden, and the table had rows 1–4.
      - `Ctrl+Z` gave back all five with their colours and 5 hidden.
      - Deleting rows 2 and 4 together: 3 → 2, 5 → 3.
      - `]` + Delete on chromosome 3's only segment renumbered the same way.
- **Delete deletes the highlight** (`traceDeleteHl`, app.js keys): `Delete` (or `Backspace` when no trace is being drawn), in or out of Edit mode. A chromosome's segments go; one shared with another chromosome only loses this number. An axis loses its unpaired segments; its synapsed part belongs to both homologues. One undo step. The click mode stays (Trace stays Trace, Erase stays Erase); without a highlight, `Delete` in Trace mode picks Erase, as before.
- **Notes in the image start hidden** (`app.pinsShown`, default off): `M` or *Show notes* shows them; turning on *Place notes* shows them. A regions file bringing notes says they are hidden.
- **The Chromosomes labels layer starts hidden** (2026-12-07, requested): `addLayer` takes `disp.visible` for labels layers too, and the layers made for a trace start hidden: an opened `.traces` file's (`Chromosomes · <file>`), the nuclei's shared one (`Chromosomes · nuclei`) and the automatic trace's. Tested on the demo for all three (and the Layers panel tick off).
- **5 chromosomes by default** (`DEFAULT_CHROMOSOMES` in ops.js; 2026-12-07, requested; was 4): the tracing form's N, tracing by hand without a form value, and an opened `.traces` file (at least 5: one with 4 shows "4 / 5" and chromosome 5 as empty; one with more keeps them). Tested on the demo for all three.
- **Tested** (demo with inv_test.traces): the section's order, and the automatic part closed; the three texts gone; a row click highlighted chromosome 2 (7 backing lines for its 7 segments) and a second click let go; `Delete` removed its 7 segments, staying in Trace and in Edit mode, and undo restored them; in Erase it stayed Erase; axis 1a lost its 2 unpaired segments of 5; `Esc` let go of a highlight without leaving Edit mode.

**Trace: tracing by clicking (as in Fiji SNT).** You click points; the stretch between consecutive clicks follows the image.

- **A new trace:** click along a chromosome. The first click sets the start point, and each further click adds a stretch from the last point. This works over existing traces too, including the automatic trace. New traces get the chromosome picked in the number row (*New traces get chromosome*; Unassign = none). Pressing a number while you draw renumbers the trace you're drawing.
- **Extending a trace:** click near one of the trace's ends, then click a point. Ends are marked with dots; in Trace mode, unassigned pieces' ends show as small grey dots. The selected trace is outlined with its ends in white. A stretch is traced from the trace's end nearest that point, and further clicks carry on from there. The new stretches take the trace's chromosome.
- **Joining two traces:** click near an end of one trace, then near an end of another. They are joined between their closest ends, along a path traced through the image. The joined trace stays selected, so you can keep joining the next piece or extending it, until `Esc`. While you draw, a click near another trace's end joins the trace you're drawing to that trace.
- **Shift+click** with nothing in progress selects a trace anywhere along it, to extend or join it.
- **Shift+click while drawing or extending: straight there** (`straight` in `traceTraceClick`, `traceStraightPath`; 2026-12-07, requested). For where the image search cannot find the right route.
  - The next stretch is a straight line from the current end to exactly the clicked position: no snapping to a bright voxel. In a single slice its depth is the slice's. On a max projection it takes the bright layer under the click nearest the start's depth (`depthCandidates`), or the start's own depth if there is none.
  - Traces, ends, junction targets and suggestions under the click are passed over. A Shift+click on the last point still finishes.
  - The stretch is made like a traced one: a point about every voxel, its voxels and their intensity, so erasing, splitting, labels and stats treat it the same.
  - **Replaced:** with a trace selected, Shift+click on another trace used to join it anywhere along it. Joins now go through its ends (a plain click near one), as everywhere else.
- **Numbers after a join:** the result is one trace, so it gets one chromosome: the active one, the ✎ row (`traceJoin`; the active number is the trace being drawn's while one is drawn new, as the table shows it). The message says what changed, and Ctrl+Z gives both numbers back.
  - **Before (2026-12-18, reported "inconsistent").** A trace drawn from scratch took the number of the trace it joined, while a selected or extended one kept its own. So drawing a piece as chromosome 3 onto chromosome 1 gave 1, while selecting 3 and joining it to 1 gave 3.
  - **Which number is active.** The active chromosome follows clicks, so it is the trace drawn, extended or selected, unless a row was clicked since. A row click then decides, and a third number wins over both.
  - **Exceptions:**
    - Two pieces of one chromosome keep its number, whatever row is active.
    - An unassigned piece takes the other's number when the active chromosome is neither of the two. The active one is then left over from before the piece was clicked, since clicks on unassigned pieces do not change it.
    - Two unassigned pieces stay unassigned.
    - With "no chromosome" active, the numbered one keeps its number.
  - **Tested** (`join_active.js`, real pointer events on the SC demo), each with the result and message checked:
    - a new trace drawn as 3 onto 1's end gave 3 (it was 1);
    - 1 selected, joined to 2 gave 1, and the other way round 2;
    - 1 selected, then row 2 clicked, then 2's end gave 2;
    - extending 2 along the image, then joining 1 gave 2;
    - an unassigned piece selected with row 3 active, joined to 1, gave 1;
    - a new unassigned trace onto 2 gave 2;
    - two pieces of 2 joined with row 1 active stayed 2;
    - Ctrl+Z after a renumbering join gave 1 and 3 back.
- **Finishing:** `Esc`, `Enter`, a double-click, a right-click, or a click on the last point. A double-click's first click places a point as usual. Its second click (within 500 ms and 8 px of the first, by `e.timeStamp`, so a slow first stretch does not stretch the gap) only finishes. It never starts a new trace, even when the first click already finished one. In 3D it then does not reset the view. While you draw, `Backspace` or `Ctrl+Z` takes back the last stretch. Once a trace is finished, `Ctrl+Z` undoes as usual and does not resume drawing.
- **Clicks on traces:** in a slice view, a click counts as a click on a trace only within 8 screen pixels of one of its ends. Anywhere else it places a point, as in SNT. `Alt`+click always places a point, even at an end.
- **Where a click lands, single slice:** it snaps to the brightest voxel within ±3 pixels and ±0.2 µm in depth.
- **Where a click lands, max projection:** the click doesn't say which depth you mean. Every bright layer at that spot is kept as a candidate, and the path search picks the layer the track continues into.
- **Following the mouse:** a dashed line runs from where the next stretch starts.
- **Trace on:** the channel the path follows is shown under the click actions and in the status line, and you can change it there. It must be the SC (ZYP1) channel. It defaults to the channel traced automatically. For **✎ Edit by hand now** it defaults to the tracing form's input.
- **Views:** place points in a slice view (Slice, or any Ortho plane). In 3D you can still join two traces by clicking one and then the other.
- **Kept on re-tracing:** traced stretches count as hand-drawn (*drawn* in the Segs list). Like Guide strokes, they are kept when you run the automatic trace again.

**Erase.** Drag over traces to remove the part under the brush. A trace erased in the middle becomes two pieces, and links the brush crosses go too.

- **Brush size:** 10 screen pixels either side of the stroke. Zoom in to erase finely.
- **Whole traces:** a click (no drag) erases the whole trace you click.
- **Depth:** on a single slice only traces near the slice are erased, the ones you can click; on the max projection, all depths.
- **What is left alone:** hidden traces.
- **Keys and undo:** Shift+drag pans, `Ctrl+Z` restores, and the `Delete` key picks Erase (in Select mode it deletes the selection).

**Showing and hiding traces.** Pieces assigned to a chromosome are drawn about twice as thick as unassigned ones (3 px against 1.3 px), and on top of them. Hiding only changes the view; it is not undone with `Ctrl+Z` and does not affect lengths or exports.

- **One chromosome:** untick it in the first column of the chromosome table. Its lines and ends disappear from every view, and so does its colour in the *Chromosomes* labels layer (slices and 3D; chromosomes 1–32).
- **Unassigned pieces:** untick the *none* row at the bottom of the table, or click **Hide unassigned**.
- **Only one chromosome:** pick it (number key or a click on its row), then click **Show only chromosome N**. **Show all** brings everything back.
- **All trace lines at once:** press `T`, or click the eye at the top of the trace table (it replaced the *Show traces* tick, 2026-12-11), e.g. to look at the image underneath. The rows dim while all are hidden. The labels layer has its own tick in the Layers panel.

**Looking at a chromosome's segments.** A chromosome's segments have an order along it (`segmentOrder`): from one end through its segments and gap bridges, piece by piece (longest piece first) when it is in several. The unassigned segments are ordered longest first. Until 2026-12-11 each table row had a **Segs** dropdown listing them; it was removed when the table was slimmed, and `[` / `]` do the same job.

- **Stepping:** click a chromosome's row, then `]` goes to its first segment and on to the next, `[` to the previous (starting from its last). This works in or out of Edit mode. After you reassign a segment to another chromosome, `]` carries on with the segment that came after it. A click on the *none* row shows the longest unassigned segment, and `[` / `]` go on from there.
- **Showing a segment** highlights it alone in white, letting go of a row highlight, and brings it into view. The slice cursor moves to its middle, so Slice shows its Z, and any slice view that doesn't show all of it is panned to it. A segment of a hidden chromosome is shown again. The mode does not change: outside Edit mode this is only for looking; with Edit on, Delete deletes it.
- **Where you are:** the line under the table gives its place (*segment 4 of 7 along chromosome 2*), its number, length and depth range.
- **Clearing:** Esc.
- **Changing it:** click ✎ in the toolbar; the highlighted segment stays selected. With the **Select** tool, `1`–`9` reassigns it, `0` unassigns it and `Delete` removes it. Leaving Edit mode clears the selection.

Hidden parts cannot be clicked, and Trace, Erase, Guide, Paint, Route and Unassign leave them alone. Editing a chromosome shows it again: assigning to a hidden chromosome, or drawing it with Trace or Guide, unhides it and the traces, and unassigning shows the unassigned pieces. A fresh trace or import starts with everything shown.

**Editing before (or instead of) the automatic trace.** **✎ Edit by hand now** in the tracing panel goes straight into Edit mode with an empty trace on the chosen input image, so you can trace chromosomes by clicking (Trace) without waiting. You can start the automatic trace at any time, also while you draw; `Esc` in Edit mode never cancels it. When it finishes, your hand-drawn segments (Trace and Guide) and the hand links between them are kept with their chromosome numbers, and the automatic pieces are added unassigned (muted), so they do not clash with your numbering. Join them to your traces with Trace, or number them with Paint. The same happens when you re-run tracing on a trace that has hand-drawn segments; assignments of earlier automatic pieces are not carried over.

**Unassign or delete.**

| Tool | Key | What happens to the segment | Use it for |
|---|---|---|---|
| **Unassign** | `0` | Taken off its chromosome. It stays in the trace, muted, and can be painted, routed through or linked again. Left out of lengths, labels and the default export (*Include unassigned pieces* exports it). | Pieces that are real SC but belong to a chromosome you haven't done yet, or that you're unsure about. |
| **Erase** (click action) | `Delete` picks it | Removed from the trace altogether, in part (drag) or in whole (click): gone from every view and export, and no tool can use it any more. Links attached to it go too. `Ctrl+Z` restores it. | Junk: background, noise, duplicates, wrong joins (erase the bad stretch and the trace splits there). |

With Unassign picked, Paint, Route and Guide unassign instead of assign: **Paint** the whole automatic piece (`Alt`+click: one segment), **Route** the stretch between two clicks, **Guide** every segment lying mostly inside the band. In **Select** mode the keys act on the selection: `0` unassigns, `Delete` deletes it.

| Click action | What a click does |
|---|---|
| **Trace** (default) | Points along a chromosome, traced through the image between clicks; a trace then a point extends it; a trace then another joins them; `1` takes the suggested way on (see above). |
| **Erase** | Drag: erase the part under the brush; click: erase the whole trace (see above). |
| **Paint** (with pieces) | Gives the whole automatic track piece to the active chromosome. `Alt`+click = that segment only. |
| **Select** | Selects a segment or gap; then `1`–`9` assigns it, `0` unassigns, `Delete` removes it from the trace, `B` toggles a gap bridge. |
| **Route** (with pieces) | Click along a chromosome every few µm: the straightest path through crossings between consecutive clicks is assigned. Where there is no path along the trace, or only a long detour, the two clicked pieces are linked directly at their nearest ends instead (a hand-drawn link; `Ctrl+Z` if that was wrong). `Esc` ends a route. |
| **Link** (removed 2026-12-16) | Joined any two pieces with a straight link, with no distance or angle limit. Click near the end of one piece, then near the end of the piece it continues into. Clicking within 0.35 µm of an end uses that end (pieces under 1 µm: the nearer end). Clicking further in cuts the segment there and joins at the cut. An unassigned piece linked by its end joins the active chromosome. Links are drawn with long dashes; `B` turns one off. `Esc` cancels a half-made link. |
| **Guide** | Drag along the true course of the active chromosome in an XY view (Slice or Ortho). The shaded band, at least 0.18 µm either side of your stroke, is where it is re-traced from the image. Both ends hook onto the nearest piece of the active chromosome within the band, or onto an unassigned piece if there is none. Segments of the active chromosome lying mostly inside the band are taken off it, since your stroke says it runs elsewhere there. Other chromosomes keep their segments, so a stretch two SCs share stays shared. With Unassign (`0`), a Guide stroke unassigns every segment lying mostly in the band. To pan without leaving Guide, hold Shift while dragging (or drag with the middle or right button). |

In Paint, Route and Select, `Shift` adds the segment as a shared stretch (two SCs lying together); with Trace, `Alt`+click lets you trace a second line on top of another. `Ctrl+Z` undoes in any mode. **Clear chromosome** and **Unassign all** let you start a chromosome over. Lengths and labels update immediately, and any chromosome that isn't a single path with 2 ends is flagged. **Renumber by length** orders chromosomes 1…N from longest to shortest. Lengths and full trace coordinates (µm) export as CSV; the labels layer exports as a CZI channel.

## Default channel for tracing

**Which channel by default (2026-11-26):** the tracing form's inputs no longer default to the first channel. They default to the **most line-like channel**, because SC tracks are long thin lines while foci are spots and DAPI is broad.
- How it is scored: on the max projection, the brightest 10% of pixels are rated by how line-shaped the image is there (from the Hessian). This takes about 0.2 s per file, once.
- Result: on 1804 and 1805 it picks T2 (ZYP1), scoring 0.55 and 0.53 against at most 0.41 for the other channels.
- Why it changed: the first channel is T1 (foci) on 1804 and T4 (DAPI-like) on 1805. Tracing by hand before the automatic trace therefore followed the wrong channel, with only 9–25% of each chromosome's trace on track; on T2 it is 94–100% (single slices).
- A channel you pick in the form or under *Trace on* is kept as long as it is loaded.

## How Trace finds the path, and how well

**How Trace finds the path.** It runs an A* search for the least-cost path between the two points through the image. The image is first sharpened along Z, as the tracer does it: Richardson–Lucy with the measured axial blur. For imported traces the blur is measured the first time you trace.

- **Cost:** each step costs its length × 1 / (0.05 + brightness), with brightness scaled 0–1 inside the search box (median to 99.5th percentile). Z steps count double, so the path stays in its layer unless the image says otherwise.
- **Search box:** 0.8–3 µm beyond the two points in XY, and 1 µm in depth.
- **Speed setting:** the search is weighted 1.5 towards the straight line. That is 2–3× faster than the exact search, at almost no cost in accuracy.

**How well Trace follows the chromosomes.** Clicks were placed along your hand traces of the two real nuclei, then snapped as above. The table gives the share of traced points within 0.1 µm of the hand trace:

| Nucleus | Clicks 2.5 µm apart | Clicks 5 µm apart | Straight lines, clicks 2.5 µm apart |
|---|---|---|---|
| 1804 (4 chromosomes, 198 µm) | 99.6% | 96% | 51% |
| 1805 (dense, 173 µm) | 98% | 84% | 40% |

**Compared with SNT, and why Trace first worked worse (2026-11-25).** SNT's default search (from its source) is the same kind of search. It runs over the whole raw image with cost 1 / intensity, rescaled 0–255 between the min and max of the box spanned by the two clicks. Re-implemented here, it scored *below* Trace's own search: on 1805, with clicks 2.5 µm apart on single slices, 93% against 95.6%. With clicks 5 µm apart, 71% against 78%. The path search was not the problem. Three things around it were:

| Problem (1805, clicks 2.5 µm apart) | Before | Now |
|---|---|---|
| **Clicks on the max projection** (Edit mode from 3D opens on it). The brightest depth was another, stacked track for about 1 click in 5. | 63% on track, 31% on other tracks | 88.5% (single slice: 95.6%) |
| **Clicking along a chromosome the automatic trace already covers.** All clicks counted as clicks on pieces, so whole automatic pieces were joined, wrong stretches included. | 43–86% on track; 112 µm traced for 78 µm | 94–100% on track, 92–98% of the hand trace covered |
| **✎ Edit by hand now** traced on the tracing form's first channel (T1, the foci, on 1804) without saying so. | wrong channel | shown and changeable under *Trace on* |

The last row is from the real interface: a click every 2.5 µm along hand-traced chromosomes 3 and 4.

- **Single slice or max projection:** single slices are still a little more accurate. Clicking chromosomes 3 and 4 by hand on 1805 gave 98–100% on track on single slices, 89–93% on the max projection.

- **Click spacing:** where chromosomes are crowded, click every 2–3 µm and at sharp turns. Clicks further apart sometimes cut across to a neighbouring track. If that happens, take the stretch back with `Backspace` and click a point in between.
- **Caveat:** the hand traces were themselves made with SNT's path search, which also favours bright paths.
- **Speed:** a click 2.5 µm from the last takes about 15–70 ms. Joining ends 8 µm apart takes about 0.5 s.

## Suggestions while tracing

**Suggestions while you trace (key 1).** While you trace, the way on is suggested from the end of your trace as a dashed yellow line with a numbered badge where it stops. It appears only where the app is reasonably sure of it. Press `1` to add it as the next stretch; new suggestions then follow from the new end. To ignore a suggestion, just keep clicking. Suggestions also appear when you select a trace by clicking near one of its ends; they continue from that end.

- **Where they come from:** an automatic trace of the whole image (or of the clipping box, when one is set), made by the same tracer as *Trace chromosomes*. If you have run *Trace chromosomes*, it is that result as it came out; your later edits do not change it. If you haven't, the same tracing runs in the background as soon as you trace by hand. It uses a second worker, so nothing else waits for it. On these nuclei it takes about 9 s, and the hint at the bottom of the view says *suggestions: preparing* until then.
- **When one is shown:** only when the last 1.5 µm of your trace runs along a chain of that automatic trace, with 75% of it within 0.15 µm and its end on the chain. The suggestion carries on along that chain.
- **Where it stops by default:**
  - at the first gap link the chain crosses;
  - at a junction where another branch turns about as well;
  - where the path changes depth sharply (more than 0.25 µm within 0.6 µm);
  - where the chain ends;
  - or at the *Suggestions* limit (5 µm by default; 3, 8, 12 µm or Off).

  Those are where the automatic trace goes wrong most often. If less than 0.5 µm is left before such a place, nothing is suggested.
- **How much to take:** `Shift`+scroll over the view moves where the suggestion stops. Scroll forward for longer, back for shorter, in steps of 0.25 µm. The bold dashed part is what `1` takes; the faint dotted line beyond it is how the automatic trace goes on, up to 15 µm, so you can see where you would be going. You can also click on the suggestion to take it up to that point (`Alt`+click still just places a point).
- **See-through** (2026-12-18, requested). You judge a suggestion by the image under it, so the line lets that image show.
  - **Now:** the bold dashed part is drawn at 50% opacity, 2.4 px wide, with no outline. The faint dotted part beyond is at 40%.
  - **Before:** opaque yellow dashes over a wider 55% black outline, which hid the track it was suggesting. The dotted part was at 60%.
  - **Same strength on every slice:** the dashed part carries `solid: true` from `traceLines`, and `drawTracePaths` skips its depth fade. Like any trace, a suggestion used to fade with distance from the slice, and it often runs into other slices.
  - **Unchanged:** the numbered badge fades as before, never below 60%.
  - **Test:** *Editing traces › draws the suggestion a key press takes see-through*, on the dense demo.
    - On its own slice the line changes the image under it by 31 on average (0–255, per channel). The old look changed it by 59.
    - 3 µm away its yellow is 71; faded with depth it would be 47.
- **Path:** each suggestion is re-traced through the image as clicks 0.8 µm apart would be. It therefore follows the track, not the tracer's straight gap links.
- **Number keys:**
  - **No trace in progress:** they pick the chromosome for the next trace.
  - **Trace in progress** (being drawn, or selected to extend): they only take suggestions; another number shows a reminder and changes nothing. A click on a row of the table (or ＋ New chromosome) still renumbers a new trace in progress.
- **Finishing a trace** before starting another: `Esc`, `Enter`, a double-click, a right-click, or **✓ Done with this trace** under the active-chromosome line. The line at the bottom of the XY view always says what the keys do at that moment.

How often they are right, from your hand traces. Tips were placed every 2.5 µm along each hand trace, with the trace so far made of Trace-tool clicks; a suggestion counts as right if all of it, up to where it stops, lies within 0.25 µm of the hand trace.

| Nucleus | Tips with a suggestion | Right | Mean length |
|---|---|---|---|
| 1804 | 40 of 74 | 39 (97.5%) | 1.9 µm |
| 1805 | 26 of 65 | 23 (88.5%) | 1.6 µm |

- **Earlier version, for comparison:** the version before this (several suggestions, longer, also where the tracer was unsure) was right 65–79% of the time.
- **Errors left:** the remaining wrong ones take a shortcut where a chromosome touches itself, or follow a track stacked in another layer.
- **Why every gap stops a suggestion:** on 1804, 12 of the 93 gap links that suggestions crossed were wrong. Neither the tracer's own cost nor the image across the gap tells which (gap brightness: AUC 0.73).
- **Speed:** a suggestion takes about 50–100 ms after each click or key press.

## How Guide re-traces, and how well

**How Guide re-traces.** It finds the cheapest 3D path through the band's voxels from one end of the stroke to the other. Bright voxels near the stroke's centre line are cheap and Z steps count double, so the path keeps to one track and layer unless the image says otherwise. It may not jump between stretches of your stroke that pass close together, such as two sides of a tight bend. The band is first sharpened along Z, the same way the tracer sharpens the whole image (Richardson–Lucy with the axial blur measured when tracing; imported .traces have no measured blur, so their bands are not sharpened). Guide re-traces from the trace's own input channel, or, for imported traces, the first visible intensity layer. **Depth.** Drawn on a single slice (Slice with *Max projection* off, or Ortho), the whole path stays within the depth where traces show and can be clicked around that slice: ±3 × *Solid within* (±0.45 µm by default, at least ±0.3 µm). It prefers to stay close to the slice, and its ends only hook onto segments within that range. A track that dives out of that range should be drawn on the slice where it continues. If no track can be followed within the range, Guide still traces, taking depth from the image, and says so. On the real stack, strokes drawn on a slice previously ran up to 0.86 µm away from it (9% of points beyond ±0.45 µm); now 0–5%, the rest being tracks that themselves leave the slice. Drawn on the max projection, the depth comes from the image: the path may start at any bright voxel near each end, in any layer. Lines are smoothed and given sub-voxel Z, as for automatic traces.

**How well Guide works.** Tested on 5 SIM-like test nuclei with 188 strokes, each 3 µm along the true path with ±0.04 µm hand wobble:

| Stroke | Re-traced points within 0.1 µm of the true path | Points nearer another SC |
|---|---|---|
| Starts and ends on pieces of the chromosome being edited | 90% | 6% |
| Ends not on any piece (no hook-up, layer chosen from the image) | 84% | 11% |
| Sloppier hand (±0.12 µm wobble), hooked up | 86% | 9% |

- **No stroke failed.** If keeping to the stroke's order finds no path, Guide tries once more without that rule.
- **Where the errors are.** Points nearer another SC are mostly at crossings and on stacked stretches. The tracer's own confident pieces score 98% on the same measure, but they avoid exactly those hard places.
- **Z sharpening** raised the 0.1 µm share by 4–7 points on every nucleus, with no clear change in wrong-track points.
- **Per stroke:** on average about +1.9 µm correctly assigned and +0.4 µm wrongly assigned.
- **Speed:** 0.1–0.3 s per stroke.
- **Real stack:** strokes along the tracer's long pieces gave back the same track (median 0.03–0.05 µm apart). That includes one whose stroke crosses itself, which failed before the stroke-order rule was refined.

## SNT .traces files

- **Save / Save as… (SNT .traces)** (tracing panel) write one path per chromosome, named `Chromosome N` and coloured as here. A chromosome that branches or is in pieces gets extra paths, `Chromosome N (part 2)` and so on. Unassigned pieces are saved as `Unassigned piece N` (always by Save, by Save as… when ticked). The file is gzip-compressed XML, like SNT's own, with this image's voxel size and dimensions. In Fiji, open the same .czi, start SNT and load the file (File › Load Tracings).
- **Saving back to a file (2026-11-27).** Where the browser has the File System Access API (Chrome, Edge), a `.traces` file opened with Open, Import .traces (SNT)… or a drop comes with a `FileSystemFileHandle` (`showOpenFilePicker`, `DataTransferItem.getAsFileSystemHandle`), kept as `trace.file` together with whether the file was gzip-compressed. Save asks for write permission on the click (`requestPermission`) and writes the file again in the same compression; Save as… uses `showSaveFilePicker` and links the trace to the new file. `trace.edits` counts edits (`traceChanged`) and `trace.savedEdits` the count at the last save, for the "unsaved changes" line and the warning on closing the window. Without the API (Safari, Firefox), Save as… asks for a name in the app and downloads the file. Tested with stand-in dialogs returning files in the browser's private storage (real writable handles): save back (gzip kept, re-read gives the edited chromosomes), the first-save question, Save as… and later saves to the new file, the download fallback, and CSV exports.
- **Import .traces (SNT)…** (tracing panel; or drop the file on the window, or pick it with Open) replaces the current trace with the file's paths. It adds a `Chromosomes · <file>` labels layer and a thin `Trace tube` mask that the labels fill. Earlier label layers stay, so you can compare them. The imported trace can be edited and exported like any other.
  - **Chromosome numbers come from path names.** `Chr 2`, `chr2`, `Chromosome 2`, `Bivalent 2`, `SC2`, a plain `2`, or an SNT tag such as `Path (5) [Chr2]` all mean chromosome 2. Paths named `Unassigned…` belong to none. If the file names no chromosomes at all, each SNT tree (a path plus its branches) becomes its own chromosome.
  - **Branches** (paths that start on another path) are joined at the branch point. Where a path has a fitted version, the fitted one is used if SNT was set to use it.
  - **Placement:** points are placed by voxel position, so the file must come from the same image (same crop). If the file's image size or voxel size differs, a warning says so.

Tested with two files written by SNT (hand traces of the two real nuclei below, one gzip-compressed and one plain XML): all paths import, and their lengths match SNT's own `reallength` to 0.1 µm. Export → import round trips give back the same chromosomes.

**SNT 5 compatibility.** Exports made before 2026-11-25 wrote `spines="false"` on every path. SNT reads that attribute as a whole number and refused those files with *"There was an invalid attribute … NumberFormatException: For input string: "false""*. Passing validation against SNT's DTD had not caught it.

- **What changed:** exports now write the path attributes as SNT itself does (`spines="0"`, colours as `#rrggbbaa`, path ids from 1, units `µm`).
- **Tested:** loaded in SNT 5.0.22 (Fiji, run headless). The 1804 hand traces exported from here load with all 4 paths, and their lengths match the original to 0.01 µm.
- **Older exports:** re-export them, or import them here and export again. Changing `spines="false"` to `spines="0"` in the unzipped XML also repairs them.

## Editing traces on large stacks (2026-11-30)

**Problem.** With a Chromosomes labels layer (after Trace chromosomes or an import), every trace click or erase refilled and re-uploaded the whole volume, even with a small clipping box. On Experiment-1805-SIM Processing-09 (2560 × 2560 × 61, 4 channels, 3.2 GB) with a clipping box of the middle 20 % in x and y:
- each edit took **1.8–4.2 s**: refilling the labels 0.5–0.7 s, a min/max scan 0.4–2.2 s, the histogram 0.1–0.2 s, the GPU upload 0.1 s, and the slice view's projection and compositing of the whole 2560 × 2560 slice;
- the first click measured the axial blur of the whole channel (3.1 s);
- the path search allocated a whole-volume Float32Array for the Z-sharpened image, 1.6 GB per channel (and a second one for the axis channel).

**Now:**
- **Labels** (`traceRefreshLabels`): only the box around the segments that changed since the last refresh is refilled: added, removed, split or renumbered segments, found by comparing edge objects and their chromosome numbers with the state at the last refresh. That box gets a 6-voxel (xy) / 3-voxel (z) margin. The fill runs on a region twice that margin and the inner part is written back in place. Only that block of the GPU texture is updated (`VolumeRenderer.updateLabelsRegion`). The range comes from the chromosome numbers, and the histogram is kept. Against a full refill after renumbering, erasing, drawing and undoing on the dense demo: 0 voxels differ.
- **Slice views:** with a clipping box, `compositeSlice` makes only the box's part of the slice, and `projectedXY` projects only the box's XY rectangle (cached per rectangle).
- **Axial blur** for path search is measured inside the clipping box (`traceZProfile`).
- **Path search:** Z-sharpened columns are kept only for the columns searched, in 65 536-column blocks behind a per-column slot index. The brightest value comes from the channel's range.

**Measured on the same stack and box** (headless Edge, Intel UHD 730):
- **With the labels layer:** clicks 1.8–4.2 s → 0.10–0.16 s; erase 1.8 s → 0.08 s; first click 3.1 s → 0.16 s.
- **By hand:** clicks 0.24–0.32 s, which is the path search sharpening columns not visited before (0.05 s where it has been); erase 0.17 → 0.04 s.
- **Memory:** 7.3 → 6.7 GB.

## Splits: unpaired axes, re-pairing and partner switches

**Model.** A chromosome's trace is an SC: two homologous axes (rails a and b) together. A segment can instead carry one unpaired axis of its chromosome: `edge.ax = 'a' | 'b'`, set when it is traced after a split (`F`).

- **Split and re-pair:** a split is a node where one synapsed segment of chromosome k meets axis a and/or axis b of k. If the axes meet again and a synapsed segment goes on, that node is a re-pair.
- **Partner switch:** an axis that ends on another chromosome's trace end is a join between two numbers, not a merge. If it ends on a synapsed end, it goes on as one of that trace's rails: `edge.to = { n: node, r: 'a' | 'b' }` on the axis segment at that node. A join to another axis's end needs no rail.
- **Undo:** edge objects are replaced, never changed in place, so undo snapshots stay valid. `splitEdge` keeps `ax` on both halves and `to` on the half at that node.
- **Junctions** (`railsAt`, `isFork`, `goOnAt`, `startsAt`, 2026-11-30). A junction is a chromosome's synapsed end where at least one rail goes on as an unpaired axis: its own axis (a split, a re-pair), or another chromosome's axis joined there (`edge.to`). From a junction with one rail taken, a stretch goes on as the other rail's axis.
  - A click within 9 px of a junction that still lacks a strand starts tracing it (`traceStartAxis`), whichever trace's segment lies nearest the click. That includes the rejoin point, where the other rail of the joined ladder starts.
  - A click on the junction a strand is about to start from no longer finishes the trace.
  - An axis end joined to another trace is not a place to go on from.
  - Tab and F say so when the other rail is another chromosome's axis.
- **Ending an axis** (`traceAxisTo`, `traceNextAxisTip`, 2026-11-30). An axis ends at one of three places:
  - its partner's loose end: they pair up, and tracing goes on synapsed;
  - a synapsed end of its own chromosome with its rail free (the part after the bubble, traced earlier): it is done;
  - another chromosome's ladder end with a rail free: it joins as that rail.

  F (or a click on the partner's end) uses the partner's end: wherever the partner ended, the axis follows. Before this, F refused when the partner had reached a ladder, which blocked closing a bubble whose later part was traced first (reported). While an axis is being traced, a click within 9 px of a ladder end with that rail free connects it there. This wins over "click on the last point finishes" when the ladder end is nearer the click. After an axis ends, the tool goes on with its untraced partner from the split. A click on a junction that still lacks a strand only starts that strand if no end of the trace under the click lies closer.
- **Homologue bookkeeping fix:** where both axes of one chromosome end on another's ladder, both now continue as its rails. The test was "this chromosome has no synapsed part at that node"; it had been "only one segment of it there".
- **Tested:** the reported bubble (later part first, axis a then b to its start, by click and by F) ends with status ok. Both axes of chromosome 2 joined chromosome 3 as rails a and b, and the Axes table follows them through, the same after save → reopen. The earlier split tests are unchanged.
- **Splits behave like ends** (`isFork`, `goOnAt`). `traceOf` lists splits among a trace's ends, so a click near one selects it like an end. A split with one axis still to trace is a place to go on from, as that axis. A click on it starts tracing that axis straight away, and an axis of another chromosome can join it (taking the rail that is free there). A split with both axes traced is skipped when extending or joining.
- **Drawing speed (2026-11-30).** The slice overlay draws each trace line in runs: stretches inside the clipping box with the same fade, in steps of 0.05. Each run is one path, and a ladder is two paths (rails along per-point normals, then rungs). Drawing every tiny segment on its own, as before, made ladders three times as costly and erasing laggy. `splitEdge` now gives each voxel to the half of its nearest point through a grid of 3-voxel cells, with the same result as searching all points.
  - **Measured** on 11-SIM Processing-11_CROP (325 × 258 × 39) with its 5 hand-traced paths, 4523 points, in the max projection.
  - **Each move of an erase drag:** 19 ms before → 4.2 ms (main without ladders: 6.7 ms).
  - **Releasing the mouse:** 248 → 77 ms (main: 226 ms), of which 54 ms is refilling the Chromosomes labels layer.
- **Axes meeting the rails** (`endDir`, `traceDensify`, `traceTaper`, 2026-11-30).
  - **Same edge for both:** the ladder's end and the axes there use the same direction, taken over the line's last ~5 screen px, and the same rail spacing (from the line's width, not its fade). Each axis therefore starts exactly on a rail end; measured as 0 px apart.
  - **Easing off the rail:** the axis then eases onto its own course over 24 px (smoothstep). Points are added every ≤ 2 px there, so this stays smooth when zoomed in far.
  - **Choosing the rail:** each axis takes the rail on the side it heads to over its first 12 px, as an angle from straight on. With two axes, the one turning more to one side takes that side. Axes that both double back to the same side still cross there.
- **Eraser size** (`traceEraseR`, `traceSetEraseR`): 2–80 screen px radius, default 10. Set it with the *Eraser radius* slider or `Shift`+scroll over a view in Erase mode. It is kept in localStorage, and a dashed circle follows the mouse.
- **Drawing** (`traceAttach`, `traceBars`). Where axes meet the end of a ladder, `traceLines` lists a junction: the node, a point 0.12 µm into the synapsed segment, and the axes there. In each view the axes' end points are moved to the rails, the axis heading most to one side taking that side. A bar closes the ladder there, in place of the end dot or split ring.

**Following each homologue** (`homologs` in tracer-ui.js): union-find over strands `node|chromosome|rail`.

- A synapsed segment links rail a to rail a and b to b along it; an axis segment links its own axis.
- At a split, rail a meets axis a through the shared node key.
- Gap links carry the rails present at both ends.
- Joins link the axis to the rail `to.r`, or to the other axis.
- Each component is one homologue. Its synapsed length is the synapsed segments it is in; its unsynapsed length is its axis segments. Its partners are the other rail of each synapsed segment.
- It is named after its lowest chromosome and rail (`3a`). A component holding both rails of one segment is flagged (paired with itself).

**Lengths** (`summarize` in tracing.js):

- `length` is now the synapsed part, gap links included. A trace without splits gives the same number as before.
- `unA` / `unB` are the unpaired axes. A link between two ends of one axis counts for that axis.
- A split or re-pair node (at most one synapsed segment and one of each axis) is not counted as a branch.
- A split with only one axis gives the status *one axis not traced*.

**SNT file.** SNT reads one parent per path (`startson` / `startsindex`), cannot store loops, and refuses a file with an element it doesn't know. Unknown attributes are dropped when SNT saves (checked in morphonets/SNT `PathAndFillManager`). Writing therefore uses only what SNT keeps:

- **Synapsed parts:** `Chromosome N`, `(part 2)`… as primary paths, exactly as before.
- **Each axis:** a path `Chromosome N axis a` with `startson` the synapsed path containing its split point (the first part, if it re-pairs onto a later one).
- **Far end:** placed exactly on the point it continues into. A partner switch adds ` -> Chromosome L rail r` (or `axis y`) to the name.
- **Reading back:** paths named `… axis a|b` with a chromosome number become axis segments. Each free end that is not its branch point is joined to another path's point within 1 nm. Path ends and the named chromosome are preferred; another axis only if it is listed earlier, so two axis ends never wait on each other. The `->` rail goes back into `edge.to`.

**Tested (2026-11-30, sparse demo nucleus, Trace tool driven through its click handler):**

- **Bubble:** chromosome 1 split, two axes, re-paired, synapsed again. Synapsed 5.27 µm, axes 2.09 / 2.14 µm, status ok.
- **Partner switch:** chromosome 2's axis a joined the clicked end of chromosome 3 as rail a; axis b ended free. The Axes table gives 2a synapsed 5.01 µm (1.88 with 2b, then 3.13 with 3b).
- **Reverse join:** a new trace started on a loose axis end.
- **Other edits:** Swap rails and its undo, Synapsed / Axis a / b in Select, and the Axes-on channel (remembered by name; axes get their own path cache) all behaved as expected.
- **Round trip:** Save → read back gives the same lengths, ends, status, rail joins and Axes table.
- **SNT 5 (Fiji, headless `PathAndFillManager.createFromFile`):** loads all 8 paths. Each axis is a non-primary branch of its chromosome's synapsed path, at the split point, and lengths match. Chromosomes 1–3 are one tree each; the part after a re-pair is a separate tree.
- **Older files** without axes import unchanged.
- **Splits as clickable points:** axis a of chromosome 2 joined chromosome 3; then `Esc`. A click on the split went on with axis b, which joined chromosome 4. Once both axes were traced, a click on the split only selected the trace.
- **An axis joined another chromosome's split** that had only axis a traced, and became its axis b (rail b). The Axes table follows homologue 1b through chromosomes 1, 3 and 2, and save → reopen gives the same tables.
- **SNT 5** loads that file: 8 paths, each axis a branch of its own synapsed path.
- **Drawing:** the two axes at a split leave from opposite rails.
- **Homologue bookkeeping:** only the end of an axis joins it to another chromosome, not the place where it leaves its own split. Before this fix, an axis leaving a split that another chromosome's axis had joined was counted as joined too, and was flagged as paired with itself.

### Inversion loops (2026-12-01)

**What was missing.** In an inversion heterozygote the two homologues fold into a loop and run round it in opposite directions. Only the crossing stays unsynapsed. The trace has four ladder ends at the crossing: the two arms and the two ends of the loop. Each one's axes go to two *different* ladder ends:
- arm A, rail a → loop start;
- arm A, rail b → loop end;
- loop start, rail b → arm E;
- loop end, rail a → arm E.

The data model could already hold this: each node has one synapsed segment and one of each axis, and the homologue union-find gives two homologues paired with each other. The tools could not build it:
- F, while tracing an axis whose partner wasn't traced, only said "trace axis b too". Once the partner had ended, F always followed it, giving a bubble, not a loop.
- A ladder being drawn could not end on a loose axis end of its own trace. Clicks on its own trace place points.
- An axis reaching its own ladder end where its letter's rail was taken wasn't offered as a connection.
- Two loose axis ends of one trace could not be joined. With the trace selected, a click on its other end did nothing.
- Joining two separately traced pieces of one chromosome took their closest ends, not the clicked ones. It did not reconcile their a/b letters: axis a meeting axis b of the other piece lost the link in the homologue bookkeeping.

**Now** (`traceSplit(here)`, `traceResynapse`, `traceLadderTo`, `traceAxisMeet`, `traceAxisTo`, `traceJoin` in tracer-ui.js):
- **`Shift+F` (⤳ Synapse here): an axis synapses again with a new partner.**
  - The tip becomes synapsed at the axis's end (`tip.resyn` remembers the axis, so `F` straight after goes back to it).
  - The first synapsed stretch makes that node a junction: one ladder, plus axis x arriving. Its other rail is open, so a click there starts that axis (`startsAt`), or another axis can end there.
  - `F` does the same when it cannot follow the partner: partner not traced, partner ended where rail x is taken, or no split at all. Before this, all three were refusals.
- **A ladder reaching a loose axis end of the same trace.** While a synapsed stretch is being drawn, a click within 9 px of the loose end of an unpaired axis of the same connected trace does three things:
  - the ladder runs to it;
  - that axis joins it as its rail;
  - tracing goes on with the other rail's axis from there.
- **Relabelling.** An axis x reaching its own chromosome's ladder end where rail x is taken but y is free becomes axis y, back to its split, if its split's rail y is still free (`canRelabel`, `relabelAxis`). The toast says so.
  - At the loop's far end, the first axis traced back to arm A's split must be b, because arm A's axis a already left there. The user doesn't need to know which letter it got.
- **Two loose axis ends of one trace meet** (while drawing an axis, or with one end selected and the other clicked).
  - The same letter makes one axis.
  - The other letter means two different homologues meet, so they pair up there, as at a partner's loose end. Joining them into one axis would pair a homologue with itself.
- **Two pieces of one chromosome** (`traceJoin`):
  - Joins involving an axis take the clicked ends, as joins between chromosomes already did.
  - Where the axis being joined has a different letter from the end it meets, the piece joined on swaps a and b throughout (`swapRails`). That covers its axes' letters and the rails other chromosomes' axes joined it as. Each piece's letters were picked on their own, so this changes no topology.

**Colours** (`railColor`, `strokeLadder(…, rails)`, `traceAttach`):
- Each chromosome's homologues get two shades of its label colour: a = mixed 50% towards white, b = × 0.68. Rungs stay in the base colour.
- Unpaired axes are drawn in their letter's shade. In the Axes table each homologue's swatch is its shade.
- **Picked colours** (2026-12-11, requested; `t.colors`, `chromRGB`, `traceSetColor`). The chromosome's length bar in the table is a colour input (it was a colour square at first). A pick goes in `t.colors[k]` as `#rrggbb`; the palette's own colour, or a right-click, deletes it. Every chromosome colour goes through `chromRGB(k, t)`: lines, ends, both shades, the keypad, and other nuclei's traces with their own `t`.
  - **Chromosomes layer:** on slices from `traceColorFor(L)`. In 3D, `traceColorUniforms(L)` sets `u_labCustom` (a bit per chromosome ≤ 32) and `u_labCol[32]`; other ids keep the shader's palette. Like the hidden set, it applies to the trace's own labels layer. Nuclei share one, so there the selected nucleus's colours apply.
  - **Saved** as the `Chromosome N` paths' colours in `.traces`. Reading back takes a colour only from paths named exactly `Chromosome N`, and only when it differs from the palette's. A Fiji file whose paths are all one SNT colour therefore keeps the palette.
  - **Unsaved:** a pick counts as an edit (`t.edits`) when the picker closes on a colour other than the one it opened with. While the picker is open the views follow live, without rebuilding the table under it.
- **Stretches, not segments** (fixed 2026-12-01, reported). A synapsed stretch is drawn one segment per click. Sides used to be decided per segment, which caused two bugs:
  - adding an axis flipped only the segment touching the split, so colours changed partway along the ladder;
  - a segment extended from the trace's other end runs the opposite way, so its colours switched where it joined.
- **How sides are kept now.** `traceLines` groups ladder segments into stretches: segments meeting two to a node, or across a gap link.
  - A union-find with parity walks each stretch one way, from its lowest-numbered segment. `L.rev` marks segments whose points run against the walk.
  - `traceAttach` flips whole stretches (`L.flip` = stretch flip XOR `L.rev`).
  - A stretch with no axes keeps rail a on the walk's +normal side.
- **Votes.** A stretch flips when most axes at its ends head to the other side. Each axis votes by its letter and the side it heads to itself. The ranking that places two axes on opposite rails would turn the first axis's vote round when the second one heads the same way, and the whole ladder with it.
- **Letters chosen so ladders keep their colours** (`traceRailLetter`).
  - A fresh split's first axis takes the letter of the rail on the side it leaves from, as drawn in the XY view with its own vote left out. Its partner gets the other letter.
  - An axis joining another chromosome's ladder end with both rails free joins as the rail on its side.
  - Adding axes therefore never recolours a ladder. Where both axes of a split head the same way, the second crosses over to its own rail.
- Where the two ends of a stretch disagree (the SC turned over), one end's axes cross.
- **Sides decided once, for every view** (`traceSideProj`, `traceAttach(junctions, proj, sideProj)`; 2026-12-04, reported).
  - **The bug.** Each view voted in its own projection, so turning the 3D view recoloured ladders. Whenever an axis at a stretch's end crossed the line of sight, the whole stretch swapped. XZ and YZ could also disagree with XY, and zooming or the clipping box could tip a vote.
  - **Sides.** The votes are taken once, in the XY plane looking down z at a fixed 60 px/µm (`SIDE_PROJ`). Every view keeps the `L.flip` they give: 3D at any angle, XY / XZ / YZ, any zoom. Only the axes' offsets and the bars are worked out in the view itself. `traceRailLetter` votes in the same projection, so new axes still never recolour a ladder.
  - **3D: a ribbon lying in the XY drawing** (`traceRibbon`, `strokeLadder(…, side)`).
    - At each point, rail a's direction is across the line within the XY plane, on the side the XY view draws it: N = ±(−Ty, Tx, 0). Where the line runs along z, the nearest direction is kept.
    - Each frame, N is projected. Rail a's offset along the screen normal is the projected N divided by the full sideways scale, × 2.5 and clipped to ±1 of the gap (`L.side`); rail b is opposite. Rungs span the rails, and junction axes leave from their own rail at its current offset.
    - **What it means:** the ladder turns like any object. Spun round about the vertical, its top rail stays on top and left and right swap; turned over about the horizontal, top and bottom swap. Looking down z, it is drawn exactly as in the XY view.
  - **Two earlier attempts the user rejected:**
    - **PRs #10 / #11:** a ribbon oriented by the axes' own 3D directions. Those can point at the viewer, so seen from behind every pair swapped sides. Reverted.
    - **Same sides relative to the line's own direction in every view:** seen from behind, a ladder running across the screen runs the other way, so its top rail went to the bottom.
  - **Tested** on the demo with inv_test.traces (10 stretches, 12 junctions):
    - **Spun 180° about the vertical:** each light rail's screen offset (x, y) became (−x, y), so top stayed top (9 of 9 clearly visible; 1 nearly edge-on).
    - **Turned 180° about the horizontal:** it became (x, −y) (9 of 9).
    - **Looking down z:** rail a was on the XY view's side at full width at every point (379 of 379).
    - The XY, XZ and YZ views agree with each other (flat ladders with the same `L.flip`).
- **Widths follow the zoom** (`traceScale`, `traceLineW`, `W_REF`; 2026-12-07, reported). Trace lines used to be a fixed number of screen px wide, so zoomed out they covered more of the image and looked fat.
  - The widths in `W_CHROM` / `W_AXIS` / `W_MUTED` are now at 60 screen px per µm: a ladder's rails are then ~0.09 µm apart, about a synaptonemal complex. Each view scales them by its own zoom: the slice views by `view.zoom`, the 3D view by px per µm at the middle of the clipping box, measured from 1 µm steps along x, y and z each frame.
  - Only trace geometry scales (lines marked `geo` in `traceLines`: segments, the white behind a selection, a second chromosome's dashes). Bridges, suggestions, end dots, split rings and bars stay a fixed size, as handles.
  - Rail spacing, rail width and rung spacing all follow the width (`ladderGap`, `railW`, rungs every 1.85 × the half-gap). `traceAttach` uses the same scaled width, so axes still leave from the rails.
  - **Rungs stay on the chromosome in 3D** (fixed 2026-12-16, reported: "the rungs slide around as I rotate").
    - **Before:** rungs went every 1.85 × half-gap screen px from the start of each run on screen. Turning the view changes a stretch's length on screen, so the rungs slid along it. They moved little where a stretch stayed side-on and a lot where it tilted towards or away from the viewer.
    - **Now:** `drawTraceSet` passes `strokeLadder` each point's distance along the line in µm (`geo.at`) and the view's px per µm (`geo.scale`, the rotation-free scale already measured for widths, `_pxPerUm`). Rungs go at multiples of `u` µm along the chromosome, with `u = 2^round(log2(step px / px per µm))`. That gives about the same density as before at the current zoom; zooming only adds or drops every other rung.
    - A stretch seen end-on shows its rungs bunched up, as a real ladder would. The slice views keep screen spacing: only zoom and pan change there, and screen px are proportional to µm.
    - **Tested:** demo with `inv_test.traces`, five camera turns. The rung counts per ladder were identical at each (37, 43, 30, 37, …). With the old spacing they changed every turn (30, 25, 27, 24, 33 for the first ladder).
  - **Limits:** the scale stays between 0.45 and 1. Lines are never under 0.8 px and rails never under 2 px either side of the centre, so zoomed far out the two rails stay apart.
  - **Zoomed in, they only shrink, never grow** (2026-12-07, reported). Above 60 px/µm the widths stay as they always were (rails 2.7 px either side). Growing with the zoom hid the structure being labelled: first capped at 4 × (rails 10.8 px either side), then 2 × (5.4 px), and both were still too wide at the zooms where the scale bar reads 500 nm (100–200 px/µm).
  - **Tested** (demo, inv_test.traces): XY at 0.25 / 1 / 2 / 4 / 8 × fit (fit = 77 px/µm) gave rail half-gaps of 2 / 2.7 / 2.7 / 2.7 / 2.7 px. In 3D, zooming in grew the rails no further than that, and zooming out shrank them to 2 px. Axes stayed on their rails; no console errors.
- **Tested** (scratch rail_test.js, 3 chromosomes, each traced in 3 clicks):
  - each was extended twice from its start end, then from its far end, split, with one axis traced to each side;
  - every node inside a stretch kept rail a on the same side of the line (12 of 12);
  - no ladder changed colour when an axis was added (30 of 30 segment ends), nor when another chromosome's axis joined one;
  - inv_test.js and the earlier split tests give the same statuses and lengths as before; split letters can come out the other way round.

**Tested** (scratch inv_test.js, sparse demo, Trace tool driven through its click handler):

| Chromosome | Built how | Result |
|---|---|---|
| 1 | Inversion traced in one pass. Arm A, `F`, axis a, `Shift+F` (`F` toggled back to the axis and `Shift+F` again), loop, `F`. Axis a was taken back to arm A's split and became b (rail a was taken). The partner went on to arm E; `F` there could not follow the partner, so it synapsed again. Then arm E, and finally the loop start's open rail b was taken to arm E. | All 4 junctions have one ladder and one of each axis; status ok; homologues 1a / 1b paired with each other |
| 2 | Both axes left loose first. `Shift+F` on axis a's end, then the loop ran up to axis b's loose end, then the rest. | The same |
| 3 | Two pieces, each split, joined crosswise: P's axis a to Q's axis b (Q swapped its letters), then P's b to Q's other end (with the trace selected). | One piece, status ok, 3a / 3b paired |
| 4 | Two pieces, each split. Axis a to axis a, then axis b drawn from P to Q's loose b end. | One piece, status ok, 4a / 4b paired |

- **SNT round trip:** each synapsed part is a primary path and each axis a branch (e.g. `Chromosome 1 axis a (part 1)`). Save → reopen gives identical length rows and Axes tables.
- **No regressions:** the four earlier split tests (splittest*.js) give the same results as before: bubble 5.27 / 2.09 / 2.14 µm ok, partner switches, rejoin points, both axes joining one ladder.
- **Drawing:** junction axes leave from their own letter's rail.
- **Demo pitfall for tests:** the demo has one bright track per chromosome. Clicks 0.15 µm either side of it snap both axes onto the same line, and the end clicked may then be the other axis's. Use offsets of at least 0.45 µm, or Alt+click.

## Several nuclei in one image (2026-11-30)

**Model** (`js/nuclei.js`). Regions are `{ id, name, box: [x0, y0, z0, x1, y1, z1] (voxels, end exclusive), source: 'proposed' | 'drawn' | 'imported', trace, traceRef }`.
- The selected region's trace is `app.trace`, as before, so every tracing tool works unchanged.
- Selecting another region parks `app.trace` and `app.traceRef` (the suggestions reference) in the region it belonged to, or in `imageTrace` for the whole image, and loads the new one.
- The clipping box is animated to the region over 450 ms (ease in-out). It spans the whole depth while moving, so the slice views reuse their max projections; the region's own depth is set at the end.
- While a region is selected, editing the clipping box sliders edits the region.

**All nuclei at once (2026-12-02).** With no region selected (Whole image), and in Edit regions, `nucOtherTraces()` lists every other region's trace.
- `traceLines(t)` and `traceEnds(t)` take any trace. For one that is not `app.trace` they leave out the selection, edit marks and suggestions.
- Slice views draw those traces before `app.trace` with `drawTracePaths` (`drawNucleiTraces`, in XY, XZ and YZ). That is the same drawing the edited trace uses: depth fade, clipping box, ladders with `colA` / `colB` per stretch, axis junction bars, end dots and rings.
- The 3D overlay gets them as `others: [{ lines, ends }]` and draws each with `renderer.drawTraceSet`, underneath the edited trace.
- They are not hit-tested: clicks act only on `app.trace`.
- **Cost on the 2048 × 2048 × 111 sample** (3 nuclei traced: 127, 364 and 139 segments; headless Edge, Intel UHD 730): 11 ms per 3D frame; 20 ms per XY slice frame and 11–12 ms per XZ or YZ frame, image included.
- **Checked:** on the demo, a nucleus's trace with 3 split chromosomes gives the same lines whether selected or not (22 lines, 15 ladders with both rail colours, 4 junctions). rail_test.js gives the same results as before the change.

**Tracing in a region.**
- `runOp(…, { keepLocal: true })` returns the results box-sized instead of adding whole-image layers.
- The trace keeps its ridge mask region-sized (`trace.maskLocal = { box, data }`). Its labels go into one labels layer all nuclei share, *Chromosomes · nuclei*.
- On the 2048 × 2048 × 111 sample a whole-image labels layer is 0.9 GB, so one per nucleus is not an option.
- `traceRefreshLabels` / `traceFillRegion` fill from `maskLocal`. For a nucleus they write only voxels in its own tube and on its own paths, including the paths of segments just removed. So where two regions overlap, each keeps the other's labels.
- Deleting a nucleus clears only its own voxels, then refills any neighbour whose tube overlapped. Undoing the delete refills it.
- Importing a `.traces` file into a selected nucleus works the same way, with the file's tube (`toTrace` now returns it box-sized).

**Channel labels** (2026-12-17, requested: "move the channel assignment section of the nuclei section to the layers section … The guess logic has been pretty flakey as well, lets remove it for now … add a way to add new channel labels"). What each channel shows is set in **Layers**, by a chip on the channel's row; the Nuclei panel's *Channels* rows and *Guess the channels* are gone. In the code a label is still a "role" (`nucRoleMap`, `nucRole`, `nucSetRole`), so callers such as `traceSCChannel`, `traceAxisImage`, `nucMarker`, depth.js and notes.js are unchanged.
- **The chip** (`UI.channelChip`, called from `_layerRow`) stands where other layers have their kind or data type (the type moves into the name's hover). Only the image's channels (`nucChannels`: the layers with `source.c`, else every full-size intensity layer) get one. With no label it is a dashed "label".
- **The menu** (`UI.labelMenu`, fixed-position under the chip, right edges lined up; above it when there is no room below). The header gives the channel and its excitation wavelength. Then every label (`nucLabels`: the built-in ZYP1, ASY1, HEI10, DAPI, then those you added, then any other a channel has from a regions file), each with a few words or "on {channel}" when another channel has it; then *No label*; then *＋ New label*, which turns into a text box with Add (Enter adds, Esc goes back). Picking a label another channel has moves it (one channel each; never refused). ↑ ↓ move, Esc closes and returns to the chip, and a click elsewhere, a scroll, a resize or `refreshLayers` closes it. A click on the chip does not select the layer.
- **Labels of your own** are kept by name in localStorage (`synaptoSnap.channelLabels`) and offered for every image; the × beside one forgets it (`nucForgetLabel`). Typing a known label in another case gives the known one (`nucAddLabel`). The assignment is not kept by channel name (see below): each image starts with none.
- **Nothing is guessed.** `channelStats`, `guessRoles`, `nucStats` and `nucRoleMap(guess)` were removed, and Find nuclei no longer guesses first. It uses `nucMarker`: the ZYP1 channel, else ASY1, else `traceSCChannel` (the most line-like channel, the tracer's own default, which stays), else DAPI.
- **Kept per image:** `nucRoleMap` drops entries for channels no longer open (layer ids are never reused, so a new image starts empty), instead of starting afresh whenever the channel list changed. So a processed layer added in the demo (where every intensity layer is a channel) no longer clears the labels.
- **Saved** in the regions file's `channels` (name → label) as before, now with any label, not only the four built-in ones (`cleanLabel`, ≤ 24 characters). On import a label set here wins over the file's. A regions file is written only with regions or notes, so labels alone are not saved.
- Layer menus show the label after the name (`layerOptName`: the Process and Analyze forms, Trace on, Axes on), e.g. "ChS2-T2 · ZYP1". The Layers header has an ⓘ.
- **Tested** on the sparse demo with two added channels (source.c 1 and 2; excitation 488 and 405 nm) and a processed layer: picking, moving ZYP1 between channels (the tracing form's input followed), ＋ New label (trimmed; "zyp1" gave ZYP1), Forget, the chip's second click, a click outside, a resize, ↑ ↓ and Esc (focus back on the chip, and Esc did not reach the app); the regions file round trip with SYCP3 (a label set by hand kept; SYCP3 offered after the stored list was cleared); Find nuclei on the ZYP1 channel; a processed layer keeps its F32 tag; at 220 px the chip stays (the type tags hide). No errors.

Before 2026-12-17 the roles were guessed: `channelStats` measured how line-like, spot-like and widespread each channel's max projection was, and `guessRoles` gave DAPI to a channel excited at ≤ 420 nm (or the most widespread), ZYP1 to the most line-like, HEI10 to a clearly spot-like one and ASY1 to the next line-like one. It was right on `6-SIM Processing-06` but often wrong elsewhere.

**Roles belong to the image** (fixed 2026-12-07, reported: "the last channels I put in seem to be there by default and pressing guess channels changes nothing"). Roles used to be stored by channel name in localStorage and applied to the next file. Zeiss names such as `T1-Cam` repeat across files, so an earlier file's choices came back. Now a new image starts with none, and a regions file brings its saved labels (`how: 'file'`). The old localStorage key (`synaptoSnap.channelRoles`) is removed.

**Proposals** (`proposeNuclei`, on the ZYP1 max projection):
1. Max-pool to ~0.25 µm pixels. *Track* pixels are those above 20% of the robust range over the median.
2. Smooth the track mask at 0.5 µm and threshold it with Otsu (at least 0.04). Close it by 0.5 µm and fill holes.
3. Seeds come from two sources:
   - maxima of the track density at σ = 1.5 µm (1 µm window, at least 0.75 × the threshold);
   - distance-transform maxima ≥ 1.2 µm that lie more than 3 µm from every other seed.
4. Watershed on the density. Neighbours are merged where the neck between them is nearly as wide as the narrower one: border distance / peak distance ≥ 0.9.
5. Each candidate is described by:
   - area, solidity and axis ratio;
   - *reach*: the 98th-percentile distance from the centre, over the radius of a disc of the same area;
   - track density;
   - *spill*: track pixels within 1.5 µm outside it that are not part of another nucleus-sized region, over those inside it.
6. **One nucleus per box** (2026-12-01). The user asked that each region hold only one nucleus: one that cannot be cropped to just itself is left out.
   - *Foreign* pixels are track pixels inside any other candidate region: a neighbour, a smeared nucleus or a fragment.
   - A candidate whose own outline box already holds more than 2 foreign pixels (about 0.5 µm of track) is left out: *part of another nucleus in its box*.
   - Debris (regions under 0.1 × the typical area) doesn't count for that.
   - Margins: of the 4⁴ combinations of 0–3 pooled pixels per side (up to 0.6 µm), the one with the widest total (then the widest narrowest side) is used that takes in no more of any region's tracks than the outline box does. A prefix sum makes each test O(1).
7. It is left out if:
   - the image edge cuts it (box within 1 µm of the edge and centre closer than 0.9 typical radii);
   - its area is < 0.45× or > 1.9× the median (*typical*) area;
   - solidity < 0.8, ratio > 1.9, reach > 1.45 (a tail sticks out) or spill > 0.1 (smeared);
   - its density is < 1.25× the threshold;
   - part of another nucleus is in its box (step 6).
8. Kept candidates become their cropped boxes. Each box's depth comes from the slices whose 98th percentile inside the box rises above 20% of the way from background to maximum, ± 0.5 µm.

**On the sample** (20 whole or partial nuclei by eye: 3 at the edge, 3 smeared or damaged, ~14 good), it proposes **8 nuclei in 1.0 s**. Each box holds one whole, clean nucleus, checked on full-resolution crops of all 8.
- Before step 6 it proposed 13. Five of those boxes took in tracks of a neighbour:
  - the touching top-right cluster of 3, whose foreign pixels in the outline box were 106, 173 and 68;
  - the diagonal pair on the left, with 3 and 10.
  
  These can't be cut down to one nucleus, so they are now left out.
- Two kept boxes had a margin cut back on one or two sides. One kept nucleus has 1 foreign pixel: a speck of the edge nucleus beside it.

It also leaves out:
- the edge nuclei;
- the smeared nucleus in the centre (reach 1.49, spill 0.11);
- fragments and rings.

Rejections of at least 0.3× the typical area are listed with their reason and drawn dashed red in Edit regions.

**Edit regions in Ortho, and left-out proposals (2026-12-07, requested).** Before, a region's depth could only be changed with the clipping box's Z sliders (Render tab) with the nucleus selected, whose range was the region's own box, not the image's; and left-out proposals could only be redrawn by hand.
- **Depth in the side panes:** in Edit regions (which shows the whole image, so the full Z range), the XZ and YZ panes of Ortho draw every region's box as they see it (`uvOf` / `withUV`: XY = x, y; XZ = x, z; YZ = z, y). The same hit-test and drag code moves or resizes a box along that pane's axes, so the three panes edit one box. The smallest depth is 0.3 µm. New regions are still drawn in XY only (a side pane gives two of the three extents); a drag on empty XZ / YZ image pans. A box the pane's slice does not cut through is drawn faint (solid on a projection). Clicking a region in Ortho moves the cursor to its middle (`nucCursorTo`), so the side panes go through it. The depth still starts from the signal (`nucZRange`).
- **Left-out proposals:** a click on a dashed red box selects it (`N.rejSel`, drawn solid), and deselects any region so `Delete` cannot mean both. Its ✓ button or `Enter` (`nucAcceptRejected`) makes it a region (`source: 'proposed'`, `edited`, so Find nuclei keeps it) with its depth from the signal, adopts the whole image's trace if it lies there, and selects it. Its ✕ button or `Delete` (`nucDismissRejected`) takes it off the list.
- **Buttons by the box** (2026-12-07, requested in place of the written hint and the panel line): in Edit regions, round buttons beside the selected box's top-right corner in every slice pane, ✓ and ✕ for a left-out proposal, ✕ for a region (deletes it, as `Delete`). Drawn with the overlay (`view._nucBtns`) and hit first by `nucHit`; a tooltip names each. Tested: a region's ✕ showed in XY and XZ and deleted it; a left-out box's ✓ accepted it, ✕ removed it.
- **Boxes in 3D** (2026-12-07, requested): the 3D view and Ortho's 3D pane draw the regions as wireframes (coloured as in the slices; left-out proposals dashed red in Edit regions), wherever the slice views show them: in Edit regions, or on the whole image. Region edits redraw 3D when they end (not on every mouse move). Undo snapshots now hold the left-out list too.
- **Tested** (demo, Find nuclei stubbed to one proposal and one left out, Ortho): a click selected the region and moved the slices to its middle; in XZ its bottom edge went up 8 slices and its top down 3 (z 4–31 → 7–23); in YZ its far edge out 2; x and y never changed; undo went back one step; a drag on empty XZ panned. The left-out box was selected by a click (the region deselected, the panel line shown), `Delete` removed it, `Ctrl+Z` restored it, and `Enter` accepted it as Nucleus 2 (z 7–36 from the signal, kept by Find nuclei).

**Max projection in Ortho, by the view buttons (2026-12-07, requested).** The *Max projection* box moved from the Z bar to beside 3D / Slice / Ortho, hidden in 3D. It shows and sets the current view's own setting: `projectXY` for Slice (as before), `projectOrtho` for Ortho (`setView` syncs it). In Ortho every pane is projected through its own depth: XY along Z (`projectedXY`), XZ along Y and YZ along X (`projectedSide`, laid out as the pane sees it, cached per layer, pane and clipping box), all inside the clipping box. `isProjected(app, axis)` says which. A click on a projected side pane takes the brightest place along that pane's depth: trace clicks (`traceClickVoxels`: a 3 × 3 column scan, then snapped as on a slice), Shift+click straight stretches (that axis instead of Z) and note anchors (`pinAnchorAt`). Tested on the demo: XZ and YZ were 15× and 6× brighter projected than as slices; the box kept separate states for Slice and Ortho; a click on the projected XZ pane landed at the brightest Y under it.

**Files.**
- **Regions:** `{base}.regions` (JSON, `format: 'synaptosnap-regions', version: 1`), where the image is `{base}.czi` (`nucRegionsName`; before 2026-12-07 `<image>_regions.json`, still read). It holds the image name and file name, dims and spacing, the channel labels by name (any label, not only the built-in four, since 2026-12-17), the whole image's `note` and `pins`, and per region its name, source, box in voxels and µm, trace file name, `note` (free text; '' when none) and `pins`.
  - **Pins** (notes placed in the image): `{ text, at: [x, y, z] µm, label: [x, y, z] µm }`. Each goes in the region holding `at` (the smallest, where regions overlap), the rest at the top level.
  - Export offers the file beside the image (`showSaveFilePicker` with `startIn` the image's handle). Import accepts `.regions` and `.json`. `Ctrl+O`, the file input and a drop open `.regions` too (`openFile` → `nucImportFile`).
- **An image with its files, in one go** (`App.openFiles`; 2026-12-07, requested: "make it so the user drags all the relevant files in"). Drop the `.czi` together with its `.regions` file and its `.traces` files, or pick them all in Open… (`showOpenFilePicker({ multiple: true })`; the plain file input takes several too). Whatever the order, the image opens first, then the regions file (nuclei, notes, placed notes), then the traces, each to the nucleus it lies in (`nucOpenTraces`). Each dropped file keeps its handle, so Save writes back to that `.regions` and those `.traces`. More than one image or regions file: the first is used and a message says which were left out. A single file opens as before.
  - **Replaced:** looking for `{base}.regions` beside an image in folders allowed with *Allow folder…* (IndexedDB-remembered directory handles, a per-session *Open {base}.regions?* dialog). A page cannot see the folder of a file it is given, and the browser asks to read an allowed folder again each session, only on a click; that was too clunky. Removed with its prompt, dialog and toast (in the history before this commit).
  - **Tested** with the 1804 crop `.czi`, its `.traces` file (a copy) and a `.regions` file, dropped onto the window as one drop in the order traces, regions, image: the image opened, then Nucleus A with its note, the whole image's note and a placed note, then the trace in Nucleus A. A round trip (image and trace dropped, a region and note made, the regions file saved, all three dropped again) came back with the region, note and trace, and nothing unsaved.
- **Saving saves the regions and notes** (`nucWriteRegions`, `nucRegionsDirty`; 2026-12-07, requested). Save (`Ctrl+S`), Save as… and *Save all traces…* also write the regions file when it does not exist yet or what it would hold changed since it was saved or opened. Without a trace, `Ctrl+S` saves just the regions file (the Export tab as before when there are no regions or notes either).
  - **Changed:** `nucRegionsSig` is the file's contents without the app version (regions, boxes, names, notes, placed notes, channel labels; not trace file names, which only say which file a trace was in, and arrive after the regions file when both are dropped in). `N.savedSig` is set when it is written, and when it is opened unless something was added to it on opening (kept regions or notes, a region grown or made for a trace). Comparing the two catches every change without tracking each edit. `nucAnyUnsaved` uses it, so closing the page asks first.
  - **Where:** back to the file opened (dropped or picked with the image) or last saved (`N.regionsFile`, asking to write once a session); else the save dialog, opening in the image's folder, named `{base}.regions`. Export… always asks where.
  - **Not** when the trace's own save was cancelled or failed (it is still unsaved). Save as… called from Save counts once (`_nucSaving`).
  - **Tested** (demo, real file handles in the browser's private file system; at the time the file was also written beside the image in an allowed folder, a route since removed): `Ctrl+S` with no trace wrote `Experiment-1805.regions`; again with nothing changed, the file was not rewritten; after a region moved and a note was placed, saving the trace wrote both (the file named the trace's `.traces`); with the trace's save dialog cancelled, the regions were not written and stayed unsaved; opening it again, nothing was unsaved.
- **Notes in the image** (`js/notes.js`, `N.pins`; 2026-12-07, requested). A point (`at`) and a text box (`label`) joined by a line, drawn in the XY view (`drawNotePins`) and in 3D (wrapping `VolumeRenderer.drawOverlay`), where the point is inside the clipping box.
  - **Not in Ortho's XZ / YZ panes** (2026-12-11, requested): there the boxes covered the side views. `drawNotePins` returns for any view but XY, and the Notes tool takes clicks only in XY (slices.js); in XZ / YZ a click does what it does without the tool.
  - **Ownership by position:** a note belongs to the region holding its point, else to the whole image (one nucleus the size of the volume). It is worked out when needed (`pinOwner`), so editing, deleting or importing regions never strands a note.
  - **Placing** (tool `notes`, *＋ Place notes in the image*): first click, the point. In a slice it is at the slice's depth; on a max projection it takes the brightest voxel in a 3×3 column within the clipping box, on the ZYP1 channel (`pinAnchorAt`). Second click, the box: in the view's plane at the point's depth. A text box over the view takes the text: Enter keeps it, Shift+Enter is a new line, and Esc or an empty text drops a new note.
  - **Editing:** drag the box or the point (in the view's plane, by the drag's offset); a drag elsewhere pans. Double-click the box to edit, Delete removes the selected note, Ctrl+Z undoes (`N.pinUndo`, 50 steps). Esc goes from placing, to the selection, to leaving the tool.
  - **Showing:** M or *Show notes* (`app.pinsShown`) shows or hides them all; turning the tool on shows them. In a single slice a note fades with its point's distance from the slice, down to 0.3. The list under the notes box shows the selected nucleus's notes (all of them on the whole image); a click selects one and moves the slices to it.
  - Edits are unsaved until the regions file is saved (see "Saving saves the regions and notes"). On Import the file's notes replace none of those placed here: notes the file lacks (by text and point) are kept.
  - **Tested** (demo): placing, text, drag (the box moved 40 px = 0.517 µm, the point stayed), undo, hide (nothing drawn), 3D (drawn), export with no regions (notes at the top level, the whole image's note), a region drawn round a note (its note moved into the region on export), and the file opened again with `openFile` (regions, notes, whole-image note back; nothing unsaved).
- **Notes per nucleus** (`r.note`, `nucSetNote`; 2026-12-07, requested). A text box under the region list edits the selected nucleus's notes (the whole image's, `N.imageNote`, with none selected); ✎ after a name marks regions with notes (the tooltip shows them).
  - **Why in the regions file, not the .traces:** each `.traces` file carries the SNT format's DTD, so a new element or attribute would make it invalid for SNT. An XML comment would be ignored by SNT but dropped whenever SNT saves the file, and path names identify chromosomes and axes. The regions file is SynaptoSnap's own, and per nucleus already.
  - **Unsaved:** see "Saving saves the regions and notes" above.
  - **Import:** notes come from the file (older files have none). A traced region's notes go with its trace to the new region where the file has none for it. The Replace dialog names untraced regions whose notes would be lost.
  - Undo in Edit regions keeps notes (they live on the region objects). Version stays 1: older readers ignore `note`.
- **Traces:** *Save all traces* writes `<image>_<nucleus>.traces` into a picked folder (`showDirectoryPicker`; downloads elsewhere) and links each trace to its file. *Open .traces…* with several files (`nucOpenTraces`; until 2026-12-17 also a separate *Open trace files…*) places each file as in "Placing traces" below. Where no region holds it, it makes a region around its paths (`nucBoxAround`: 1 µm / 0.5 µm margin).

**Placing traces (2026-12-03).** Before this, *Open trace files* took the first region containing the centre of a file's box. Two files falling in one region replaced each other without a word. `Ctrl+O`, a drop and the tracing panel's Import put a file into the selected nucleus wherever it lay, which could be outside that nucleus's box, so the trace was never drawn when its nucleus was selected. A trace opened before Find nuclei stayed the whole image's and never joined its nucleus. Now:
- **Which region:** `nucRegionFor(t)` measures the share of a trace's chromosome paths (all its paths when none is assigned; at most ~4000 points) inside each region in XY. The best region with at least half of it wins, the smaller one on a tie. `nucFitTrace` then grows that region where the trace sticks out (0.3 µm margin), so the clipping box never cuts the trace when its nucleus is shown.
- **Never two files in one region per batch:** the second gets its own region.
- **A region that already has a different trace**, or the same file's trace with unsaved changes, asks first (`confirmDialog` now takes a second button label): *Replace* or *Own region*, or for the same file *Open again* or *Keep mine*. The same file with no unsaved changes is replaced as before.
- **One way in:** `App.openTracesFile` is used by `Ctrl+O`, drops and the tracing panel's Import. With regions it goes through `nucOpenTraces`. A drop of several `.traces` files goes through `nucOpenTraces` too, with or without regions.
- **The whole image's trace joins its nucleus:** `nucAdoptImageTrace` runs after Find nuclei, region Import, a region drawn in Edit regions, and opening several trace files.
  - **A trace is a nucleus the user has given, and is never left out** (2026-12-07, reported: "the user is giving you a nucleus"). Before, it joined only a region holding 80 % of it with no trace yet; a trace spanning two proposals, or one in a nucleus Find nuclei left out (cut by the edge, smeared…), stayed with the whole image, in no nucleus, and the left-out nucleus was drawn dashed red over it.
  - Now it joins the region holding at least half of it (as opening a trace file does) when that region has no trace, and the region grows to hold all of it. Otherwise it gets a region of its own around its paths (`nucBoxAround`), named after its file. Find nuclei does this even when it finds no nucleus at all (`nucAdoptImageTrace(true)`).
  - Proposals its region then mostly covers (over half of the smaller, in XY; not edited, no trace) are dropped (`nucDropCovered`): the trace says that is one nucleus. Find nuclei's count leaves them out.
  - Left-out candidates over a nucleus with a trace are no longer listed or drawn.
  - **Tested** (demo with inv_test.traces, `NucleiCore.proposeNuclei` stubbed): finding nothing, the trace's nucleus left out ("cut by the image edge"), split between two proposals each holding under 60 %, and mostly inside one proposal. Each time the trace ended up in a region holding all of it: its own region in the first two cases (with the left-out marker gone), the larger proposal grown to hold it in the third (the other proposal dropped), and the proposal it was in in the fourth.
  - Once in its region, the trace moves into it. Its tube is cropped from its whole-image mask to the region (`maskLocal`), and its labels are refilled into *Chromosomes · nuclei*. Its whole-image labels layer is removed, and so is its tube layer if it was made when the file was opened (`L.madeForTrace`). Edit history, file link and unsaved state go with it.
- **Without regions:** a second file that lies apart from the trace shown (`nucOpenApart`: less than half of either within the other's extent) gives each its own region instead of replacing it. One in the same place replaces it as before, and the replaced trace's own layers (`madeForTrace`) are now removed, so its labels no longer linger in 3D.
- **Region Import** keeps each trace with the new region that holds it, or else one of the same name holding at least 20 % of it. A traced region that matches neither is kept (renamed "… (kept)" if its name is taken), not dropped.
- **Instant selection:** `nucSelect(…, { instant: true })` now cancels a box animation still under way. Before, the animation went on and carried the clipping box back to the region picked before.
- **Checked** (demo, two hand traces in its left and right halves, Find nuclei stubbed to propose two regions, or one over both): 20 orders of opening before and after Find nuclei. They cover `Ctrl+O` with the wrong nucleus selected, one file or two, drops, drawn regions, the regions round trip, and reopening the same file. In every order each trace is listed in its nucleus and drawn both when it is selected and in Whole image, with no stale layers. Labels after adoption match a direct import voxel for voxel (1884 voxels, chromosomes 1 and 2), and later edits refresh them. The earlier end-to-end nuclei test passes unchanged.

**Re-tested 2026-12-01** with one nucleus per box, headless on the sample:
- Find gives 8 nuclei in 1.0 s.
- Every later step gives the same results as below, with no errors:
  - the animated selection (14 frames, longest 91 ms);
  - an automatic trace in nucleus 2 (364 segments, 4 chromosomes, all 39 062 label voxels inside its box);
  - the regions round trip;
  - Save all and Open trace files;
  - Edit regions;
  - deleting a traced nucleus and undoing it.

**Tested** (2026-11-30), driving the app by script, by real mouse drags and clicks in the built-in browser, and headless on the 3.7 GB sample:
- the roles guess and Find nuclei;
- selection: the box ends exactly on the region; the animation ran at 13 frames in 0.7 s, longest 110 ms (headless, Intel UHD 730);
- a hand trace in nucleus 1 and an automatic trace in nucleus 2 (6.5 s, 212 segments, 4 chromosomes). Labels: 17 120 voxels, all inside nucleus 2's box;
- a renumber in nucleus 2, which refreshed only its labels;
- switching back and forth keeps each trace; `N` / `Shift+N`;
- Export, then Import of the same file: same 13 boxes, traces kept;
- Save all traces (2 files), then forgetting both traces and *Open trace files*: each file went back to its nucleus with the same chromosome count;
- Edit regions: draw (depth found automatically), resize, move, undo, delete and undo-delete. Labels: 14 031 → 0 → 14 031 voxels;
- deleting a traced nucleus clears exactly its labels; no errors.

## Depth context in the slices (2026-12-11)

`js/depth.js`. One intensity channel gets depth context. By default it is the channel labelled ZYP1 (in Layers), else the selected layer; the Depth popover can pin another. `compositeSlice` (slices.js) hands that channel to `depthAccumulate` in place of its usual look-up-table pass; every other layer is drawn as before.

- **Single plane (onion skin).** For each pixel, with `b(z)` the channel's displayed brightness (its own contrast and gamma, 0–1):
  - The plane is drawn as `b(z0)` in white, or through the channel's own colour table.
  - On each side the ghost is `max over k of b(z0 ± k) · w(k · Δ / R)`, where `Δ` is the slice spacing along the view's axis, `R` the range, and `w` the attenuation curve for that side. Planes outside the clipping box don't count.
  - The ghosts are added only where the plane is dark, scaled by `max(0, 1 − 1.6 · b(z0))`, so the plane you click on always stays as it is. Their colour is the brighter of `up · C_above` and `down · C_below`, times 0.85 × strength. The two colours can be picked in the popover; the defaults are pink `#ff4d8c` and cyan `#26bfff`.
- **Attenuation curve.** 2–12 points `[x, w]` with `x` from 0 (next to the plane) to 1 (the edge of the range), one list per side, joined by a monotone cubic (Fritsch–Carlson), so the curve never overshoots its points. The ends can be moved only up and down. Weights below 0.004 are skipped. With *Same above and below*, editing one side copies it to the other.
- **Max projection.** The maximum and the slice it came from (argmax), along the view's axis inside the clipping box, cached per layer and box. The colour is Turbo (its darkest 8 % at each end left out). It runs between the 1st and 99th percentiles of the argmax, weighted by brightness, over pixels brighter than 0.2, so the colours span the depths the tracks cover rather than empty slices. The brightness is `b(max)`.
- **Axes.** Each slice view uses its own axis: XY along z (neighbours ±W·H in the data), XZ along y (±W), YZ along x (±1).
- **Speed.** A 1024 × 1024 XY slice with ± 0.6 µm (5 planes a side at 0.1 µm) took 27 ms. The depth-coloured projection of a 1024 × 1024 × 34 stack took 81 ms once; it is then cached. The demo nucleus (231 × 231) went from 1.0 to 2.7 ms per slice.
- **The popover moves** (2026-12-11, requested). Dragging its title bar moves it (`dragBy`, pointer capture, kept inside the window). It then opens where it was left for the rest of the session (`moved`); a double-click on the title bar sends it back to its usual place: under the ▾, its left edge at the button's (kept inside the window). It opened at the right edge, over the tools panel, until 2026-12-16 (changed, requested).
- **Settings** (not the on/off switch or the channel) are kept in localStorage under `synaptoSnap.depthContext`. The slice image cache key includes the channel Auto resolves to, since that follows the selected layer.

## Test nuclei (Demo volume)


- **Dense pachytene — SIM-like** (`js/demo-dense.js`) is modelled on the real stack `Experiment-1805-SIM Processing-09_processed.czi`. Each click makes a new random nucleus with known ground truth.
  - **What's in it:** 4 SCs, about 170 µm in total, packed in a flattened, dome-shaped nucleus of 6.4 µm diameter and ~2 µm depth. The tracks are wavy, with their direction decorrelating over ~0.5 µm. They lie in layers ≥ 0.28 µm apart, climb over each other now and then, and have their telomeres at the envelope. They have beaded intensity, dim stretches and short gaps.
  - **Imaging:** a SIM-like PSF (0.2 µm across a track, 0.6 µm in Z) with weak axial side lobes. Reconstruction ringing leaves a dark halo after clipping. There is grainy noise inside the nucleus only, clipped at 0, and dim nucleoplasmic foci.
  - **Calibration:** it was matched to the real stack on the intensity histogram inside the nucleus, the track profile in xy and Z, nucleus shape, track spacing and overlap, curvature, and how the tracer breaks it up (pieces, free ends, junctions).
  - **Total SC length:** the real nucleus probably holds 160–210 µm of SC (estimated from mask volume and total signal), more than the ~120 µm the tracer recovers.
- **Sparse pachytene** (`makeSCDemo`): 4 short SCs (42 µm) that the tracer can separate fully automatically.

## How well the tracer works

- **Dense SIM-like nuclei** (version 2026-11-24b, 22 random nuclei the settings were not tuned on: 4 default, 3 each with curvier, straighter, more crowded or thicker packing, and 3 each with narrower (0.18 µm) or wider (0.28 µm) axial blur):

  | | Before (form defaults of 2026-11-24a) | Now |
  |---|---|---|
  | Each chromosome's length found in its own pieces, after perfect assembly | 74% | 85% |
  | SC length not traced at all | 18% | 9% |
  | Pieces to click for 90% of each chromosome (4 chromosomes) | 42 | 34 |
  | Wrong joins (junction + gap) | 4.5 | 3.8 |

  - **Where the gain comes from:** the finer ridge scale gives completeness 74% → 80%. Sharpening along Z gives 80% → 85% and most of the drop in clicks, and it improves every one of the 7 kinds of test nucleus.
  - **Scoring:** a join counts as correct when the same true SC runs along both arms and is continuous across the junction or gap. This label also handles merged tracks; the older "majority owner" label reported about twice as many wrong joins as there are.
  - **What did not help** (each tested on the same nuclei; kept out): allowing gap bridges from arms that stop at a junction (8% fewer pieces but as many extra wrong joins); judging gaps by the arms' Z levels; image cues inside junctions (intensity along the candidate path, track brightness, Z-thickness, curvature continuity), none of which added information beyond bend and Z change; choosing the ridge scale from the measured track width; ridge threshold 1.0 or 1.2; stronger *Keep tracks in their Z layer*; longer max gap.
  - **What limits it:** with perfect join decisions (tested with the ground truth) there would be only ~3 wrong joins but about as many pieces, so the remaining pieces come from where tracks break (gaps, dim stretches), not from wrong choices. About 6% of SC length still runs merged with another track and is traced only once; mark such stretches as shared (`Shift`) when assembling.
- **Faint-ridge links** (version 2026-11-24c), on the same 22 held-out nuclei:

  | | Without links | With links |
  |---|---|---|
  | Pieces | 49 | 40 |
  | Pieces to click for 90% of each chromosome | 34 | 29 |
  | Correct gap joins | 20 | 27.6 |
  | Wrong gap joins | 1.5 | 2.3 |

  - **Result:** 7.6 more correct joins per nucleus for 0.8 more wrong ones, so the added links are 90% correct. Every one of the 7 kinds of test nucleus has fewer pieces with links.
  - **How the rule was found:**
    - After the existing joins, each nucleus still has ~26 pairs of free ends that truly continue each other. About half are farther apart than the max gap. Most of the rest fail the angle test because the two ends overshoot side by side.
    - Geometry alone (distance, bend, Z agreement, curvature extrapolation) could add joins at only ~78% precision.
    - The faint-ridge link raised that above 90%. Requiring a tip removed the worst case: two arms stopped at junctions, linked correctly only 2 times in 7.
    - Everything was designed on 12 separate nuclei and only then run on the 22.
  - **Also tried for joining, and left out:**
    - Re-pairing arms left free at the same junction: ~78% correct.
    - Signal along the gap, ridge orientation along the predicted path, and distance from the nuclear edge: they add little once the faint-ridge link is used.
    - "Over/under" completion of a track interrupted where it crosses another: gaps that cross another track are mostly *false*.
    - Vetoing existing short bridges that have no ridge link: fewer wrong joins, but as many extra clicks.
    - A looser threshold (0.4): 2 more joins per nucleus, at 84% precision for the extra ones.
- **Sparse nuclei** (fully automatic separation into 4): 82% mean voxel accuracy over 12 nuclei, against 80% without sharpening. Individual nuclei flip both ways (on the first 8 alone it was 81% against 86%), because one changed decision moves a whole chromosome. Faint-ridge links never run here (only in the dense mode).
- **Real dense nucleus** (`Experiment-1805-SIM Processing-09_processed.czi`, ZYP1 = channel T2): automatic separation into 4 is not reliable; you assemble the pieces with Paint and Route.
  - **Now:** 49 pieces. The measured axial σ is 0.23 µm, so sharpening uses 0.21. Half the traced length is in pieces of 5.3 µm or longer, and 128 µm is traced in total.
  - **Before (2026-11-24a form defaults):** 58 pieces, half the length in pieces of 3.0 µm or longer, 121 µm traced.
  - **What changes on this stack:** sharpening changes the skeleton more here than on the test nuclei. Junctions fall from 34 to 11, and the tracks come apart into separate stretches that are joined across gaps instead: 45 gap bridges against 16. Gap bridges were 93% correct on the test nuclei, but on this stack they can only be checked by eye.
  - **Checks:** sharpening did not create doubled tracks. Trace length with another trace 0.12–0.5 µm directly above or below it fell from 6% to 2%, and no extra trace length comes from dim signal.
  - **Faint-ridge links (2026-11-24c):** 7 links, 0.26–0.69 µm long. Pieces fall from 49 to 42, and half the traced length is now in pieces of 8.1 µm or longer (was 5.9). By eye, two links clearly follow a bright stripe, one probably does, and four sit in crowded spots where I can't tell.
- **Hand-traced real nuclei** (version 2026-11-24f). Two real SIM nuclei with complete hand traces made in SNT, each with 4 chromosomes: `Experiment-1804-SIM Processing-08_processed_crop.czi` (198 µm of SC) and `Experiment-1805-SIM Processing-09_processed.czi` (173 µm, much overlap and doubling back). ZYP1 is channel T2 in both.

  | | 1804 before | 1804 now | 1805 before | 1805 now |
  |---|---|---|---|---|
  | Hand-traced length the tracer covers | 95% | 95% | 95% | 95% |
  | Pieces | 22 | 18 | 42 | 32 |
  | Pieces to click for 90% of each chromosome | 21 | 19 | 28 | 21 |
  | Correct joins | 65 | 69 | 53 | 64 |
  | Wrong joins | 5 | 5 | 4 | 4 |

  - **Scoring:** a trace point covers the hand trace within 0.12 µm in xy and 0.3 µm in Z. A join is correct when the same hand-traced chromosome runs along both arms and continues across the junction or gap (a strand that doubles back counts as a different place). Joins whose arms are not on the hand trace are not judged (0 and 3).
  - **Why chromosomes broke into pieces** (piece ends that are not chromosome ends, before the change): end-to-end gaps of 0.27–0.69 µm (9 and 24), a tip stopping 0.3–0.6 µm short of the side of another piece where the chromosome then runs along that piece for 0.7–8 µm (16 and 25), and junctions where the continuation went to another piece (9 and 11).
  - **Bright-gap links:** at the real gaps the stubs often point 60–120° away from each other, so the angle rule rejected them. Among candidate joins between free ends, the brightness along the gap separated true from false far better (AUC 0.86 and 0.89) than distance (0.73–0.75) or bend (0.59–0.70). Weights fitted on one nucleus and tested on the other added 4 and 11 links with 1 wrong one; the shipped weights (fitted on both) add 2 and 6, all correct. A looser threshold added more links, but on 1804 the extra ones were wrong as often as right.
  - **Max bend 75° for dense nuclei:** fewer pieces on both nuclei with no more wrong joins. On 6 sparse test nuclei the exact search made 3 more wrong joins at 75°, so it keeps 60°.
  - **On 6 dense test nuclei** (synthetic, not used for fitting) both changes together: pieces 230 → 172, clicks for 90% 196 → 157, correct joins 315 → 354, wrong joins 32 → 42. The bright-gap pass is less precise on the synthetic nuclei (about 65% of its links right) than on the real ones; the real data decided.
  - **Checked and kept as before:** Z-sharpening (without it coverage falls from 95% to 89% and the clicks rise by half), faint-ridge links (without them 1804 needs 22 clicks instead of 19), ridge threshold, ridge scale (its effect jumps around from one value to the next on real data), and *Keep tracks in their Z layer* (no effect).
  - **Not solved — shared stretches:** about a quarter of each hand trace lies where two chromosomes run together as one track, and most remaining breaks are where a chromosome joins such a stretch. Pieces cannot share a track, so the tracer stops there; assemble these with Guide (draw along the shared stretch for the second chromosome) or `Shift` (shared).

## Testing done

- **Integration tests** (2026-12-18, [tests/README.md](../tests/README.md)). `tools\test.ps1` runs them in headless Edge; `.github/workflows/tests.yml` runs them on every pull request.
  - Each test drives a fresh copy of the app (`index.html?test`) through real pointer events, buttons, keys and the app's own open and save paths.
  - **Areas:** start-up and views; CZI export and reopen; `.traces` round trips, homologue exports and the forgiving reader; homologue labels on reported cases and random networks; hand editing (joins, splits, partner switches, loops, Delete, Esc and the view); the automatic tracer scored against the demos' truth; 3D graphics-memory fallbacks; voxel size and cropping; several nuclei and the regions file.
  - **Found while writing them:** with Edit mode on and no trace, Esc switched editing off. Now Esc never leaves Edit mode.
- Reading: six public Zeiss sample files covering multi-scene, time series, mosaics, RGB, tiled Z-stacks and a 24-tile scene.
- zstd decoding: checked with hand-built zstd and hi/lo-packed subblocks.
- Export: round-tripped bit-exactly for 8-bit, 16-bit and float, including cropped regions. The segment layout matches a ZEN-written file.
- Tracing: benchmarked on 22 dense SIM-like nuclei that were not used for tuning, in 7 variants (see *How well it works*), and 12 sparse ones. Sanity-checked on the real example stack. The axial-blur estimate returned 0.18, 0.22 and 0.29 µm on test nuclei rendered with 0.18, 0.22 and 0.28 µm.
- Tracing on real data: scored against complete hand traces (SNT) of two real SIM nuclei; the 2026-11-24f changes were checked through the app itself (worker and form defaults) on both, and on 6 dense and 6 sparse test nuclei.
- Hand editing: Link (end-to-end and mid-segment cuts, undo) and Guide (scored against ground truth on 5 test nuclei, and on the real stack) were driven both from scripts and with real mouse clicks and drags.
- Showing and hiding traces: checked on the real 1804 nucleus in Slice and 3D, with the table ticks, buttons and `T` key. Hidden pieces could not be clicked or removed by strokes, and assigning to a hidden chromosome showed it again.
- Segment list: on the same nucleus, every consecutive pair in each chromosome's list was joined by a node or gap bridge. The Segs dropdowns in the table were checked:
  - picking stays out of Edit mode and leaves the click mode alone, also from 3D and from hidden unassigned pieces;
  - opening a dropdown doesn't select its row;
  - `[` `]` stepping and Esc work outside Edit mode, and so does the dropdown's clear option;
  - the highlight carries into Edit mode, where Select reassigns it, stepping continues after the reassign, and undo works;
  - leaving Edit mode clears it.
- Trace and Erase (2026-11-25), on 1804 and 1805 with pointer events on the XY slice and some real mouse clicks:
  - **New trace:** 4 clicks along a hand-traced chromosome gave 3 stretches.
  - **Extend:** a stretch started at the clicked trace's nearest end.
  - **Join:** two traces were joined between their closest ends along the image. A chromosome 2 trace took chromosome 1's number; an unassigned automatic piece took chromosome 2's number. A join from 3D worked too.
  - **Erase:** a brush stroke across the middle cut 0.57 µm and split the trace (4 ends); a click erased a whole piece.
  - **Finishing and taking back:** `Backspace` stepped back to the start point and then dropped it. A right-click, `Enter` and `Esc` finished. `Alt`+click placed points on a trace. A number renumbered the trace being drawn.
  - **Undo:** worked after a finish and did not resume drawing.
  - **Older tools:** Guide still works (from *More tools* then; from the toolbar since 2026-12-16).
  - Path accuracy is in the table above.
- Suggestions while tracing (2026-11-26, second version), on 1804 through the app (pointer events on the XY view, key and wheel events), by hand before any automatic trace:
  - **Background trace:** *Edit by hand now* started it; it was ready after 8.8 s, and the hint said *suggestions: preparing* until then. The main worker stayed free.
  - **Taking part of one:** three Shift+scroll notches forward and one back moved the end from 1.0 to 1.5 µm without changing slice; `1` then added exactly 1.48 µm. A click on a suggestion 1 µm along it added 0.97 µm.
  - **Number keys:** with a trace in progress, `3` changed nothing and showed the reminder. After **Done** (which then hid itself) `3` picked chromosome 3.
  - **Accuracy:** see the table above.
- Depth context (2026-12-11), on the dense demo nucleus in Slice and Ortho, with real clicks and drags:
  - The header switch, the `D` key and the popover all work. Dragging a curve point changed the weights, mirrored to the other side when linked, redrew the slice and was remembered after a reload.
  - Pixel checks on the composite image: default (white plane, pink and cyan ghosts); *Channel colour* (the plane in the channel's orange); *Above only* (no cyan); *Below only* (no pink); a clipping box one slice thick (no ghosts); a hidden channel (no depth context); Depth off (as before).
  - Max projection: coloured over the fitted 1.5–3.6 µm. All three Ortho panes worked, each along its own axis; the key moves below a pane's title when the pane is narrow.
  - Ghost colours: picking green for *above* turned the higher ghosts green (no pink left) and was remembered; ⇄ swapped the colours and both pickers; ↺ restored pink and cyan.
  - Not yet tried on a real .czi in the app.
- **Not yet tested:** opening the exported files in ZEN or Fiji. Please check one before relying on them.

## Layout at different sizes (2026-12-11)

The side panels (`aside`) are CSS size containers (`container-type: inline-size`), so their contents follow the panel's own width rather than the window's. A panel can be 180–600 px wide: its default is 300 / 340 px, or 250 / 300 px in windows of 1100 px and less. The rules are at the end of the panel styles in `index.html`; widths are the panel's content width.

- **Chromosome table:**
  - ≤ 440 px: tighter cells and 11 px text.
  - ≤ 340 px: headings wrap.
  - It fits without scrolling sideways in panels from 280 to 600 px; below that it scrolls inside its own box.
- **Forms:**
  - ≤ 360 px: the label column of two-column rows (`.row2`) narrows from 112 to 100 px.
  - ≤ 300 px: labels narrow to 80 px and slider rows to 78 / 56 px. Number boxes lose their spin arrows so the value fits, and menus use 12 px text.
  - ≤ 215 px: labels go above their controls, long buttons may wrap, and the summary tiles stack.
  - Chrome draws no "…" in a `<select>`, so menus have to be given the room.
- **Other narrow-panel changes:**
  - The layer type tags hide at ≤ 250 px.
  - The voxel-size row is a grid without spin arrows, on two rows at ≤ 250 px.
  - Rows of colour swatches wrap.
  - The *Display ·* heading is one line with an ellipsis, with the full name in its tooltip.
  - In the Export channel list the type goes under the name when they do not fit side by side.
- **Header:** buttons no longer shrink over each other; the file name gives way first and has the full name as its tooltip. Narrower windows drop, in turn:
  - the Morgan Group link at ≤ 1180 px (it is also in the quick guide);
  - the version at ≤ 1000 px;
  - the app's name at ≤ 860 px (the icon stays).
- **Edit-mode hint** along the bottom of the XY view: it keeps clear of the scale bar, and wraps onto up to three lines instead of being cut short.
- **Checked** with a script that measures, in every right-panel tab:
  - panels and the header scrolling sideways;
  - elements running past their panel;
  - menus and boxes whose text does not fit;
  - buttons whose text overflows;
  - overlapping controls;
  - tables scrolling inside their box.

  It ran on the dense demo with two extra channels with long names and an automatic trace, at windows of 840, 1024, 1280, 1440 and 1920 px and panels of 180–600 px, and the results were looked over in screenshots. Before: up to 24 problems per size, including a horizontal scroll bar in the Render tab and a table 89–129 px too wide. After: none at the default panel widths, except menus and boxes showing long user-given names (a derived layer's name, the export file name).

## Analyze tab: what starts folded (2026-12-11, requested)

- **Notes** (nuclei.js) sit in a fold, `details.moretools.notes-fold`, under the region list: the notes box, *Place notes in the image*, *Show notes* (key `M`) and the list of placed notes. It starts closed. Its summary reads *Notes · ✎ · 3 in the image* (the count muted; until 2026-12-16 in brackets) when there is text or placed notes, with the not-saved marker after it. Open or closed, it stays so when the panel is rebuilt (`ui.notesOpen`).
- **Spot detection, Object measurements, Pattern spectrum and Line profile** start closed. Nuclei and Chromosome tracing start open, as before.

## Homologues: colours, tolerant joins, measuring along them (2026-12-17, requested)

The user weighed writing each homologue as its own continuous path (overlapping where synapsed) as the file of record, and set it aside. Every trace made in Fiji before SynaptoSnap has one path per SC, its length the SC length, and scripts summing path lengths would silently change meaning on new files. So the `.traces` file stays SC-first (above), and homologues are modelled inside the app and exported separately. The user's requirement: the HEI10 foci pipeline must be able to connect foci by distance through their axes, synapsed or not.

- **Homologue colours** (`homologColor`, tracer-ui.js). `homologs(t)` already followed each homologue through splits, gap links, partner switches and axis-to-axis joins with a union-find on (node, chromosome, rail). A rail or axis is now drawn in the shade of its homologue's label, which is also its name in the axis rows. Only partner switches (and axis-to-axis joins between chromosomes) change anything: chromosome 5's rail b takes 3a's shade where axis 3a goes on as it. A homologue paired with itself somewhere (`self`, ⚠ in the table) keeps the plain shades.
- **A homologue's label: a matching (fixed the same day, reported twice).** The user traced two chromosomes, each in two synapsed sections. They sent axis 1a on as rail a of chromosome 2's second section, and axis 2a on as rail a of chromosome 1's second section. Each of those two homologues then runs as "1a" somewhere and as "2a" somewhere.
  - **First rule:** the lowest member (lowest chromosome, then a before b). Both became 1a: two light-blue homologues and no light green.
  - **Second rule:** the label of the part a homologue starts on. A switch passed its colour on to the rail it joined, and parts a switch arrived on were not counted. That held only if the switches were drawn the way the user first did. Drawn the other way, chromosome 1's second section became the start of an axis 1a, and both were 1a again. The user asked for the colours to be worked out from the graph.
  - **Now** (`homologLabels`): labels are given out as a bipartite assignment between homologues and the labels they run as.
    - It is solved as a minimum-cost assignment (`hungarian`, O(n³) on a square matrix).
    - Cost is 10 − preference for a label the homologue runs as, and 1000 for any other. So the assignment gives out as many distinct labels as the trace allows before preferences count.
    - Preference: +2 if the homologue has an unpaired axis of that label (the axis keeps the shade of the rail it was traced from, and a switch passes it on), plus 1 / (1 + the lowest segment index with that label) (the part traced first keeps its colour).
    - A homologue left without a label (more homologues than labels, e.g. a chromosome in loose pieces) takes its best one anyway. The same shade, named 3a (2); the one that got the label is named first.
    - The direction of a switch still sets the colour where there is a choice. It can never make two homologues share one when a distinct assignment exists.
  - **Tested** by rebuilding the user's steps as files (scratch `hom_test.js`):
    - after 1a's switch, chromosome 2's second section is 2a / 1a;
    - after 2b pairs up into it, 1a / 2b;
    - after 2a's switch, chromosome 1's second section is 2a / 1b. Homologues 1a, 1b, 2a, 2b; 1a pairs with 1b and 2b; the homologues file names them `Homologue 1a + 2a` and `Homologue 2a + 1a`.
    - The last switch drawn the other way (from chromosome 1's second section): the same four labels and the same colours.
    - Both switches drawn the other way: four distinct labels. The axis drawn from chromosome 2's second section keeps light green and passes it to chromosome 1's first section.
    - The single switch, the inversion loops and the pieces without axes come out as before.
    - `hungarian` matched a brute-force search over all permutations on 420 random matrices (n = 1–7, 40 % of entries forbidden).
- **Three or more chromosomes in partner switches (fixed the same day, reported).** The user saw it break with more than two chromosomes. A random test found three faults. It builds networks of 2–4 chromosomes, each in 1–3 synapsed sections, and wires every section end's two axes to a random later section start: any chromosome's, one-to-one, and within a chromosome onto the same letter only (scratch `hom_stress.js`). The truth is followed rail by rail, and rings (closed loops of homologues) are counted. 22 of the first 150 networks failed.
  - **Two foreign axes at one section end met each other.** Axes from chromosomes 1 and 3 both going on as rails of chromosome 2's section were also joined to each other (an axis-to-axis join), so one "homologue" covered both rails. Now an axis ending on another chromosome's synapsed end joins only the rail it goes on as. Axes meet each other only where no synapsed end is.
  - **Two axes of one chromosome with the same letter ending on one section were one key.** `homologs` keyed an axis end by (node, chromosome, letter), so they fused. Where an axis ends on another chromosome's synapsed end, its end now gets a key of its own (`onto`, `endKey`). `list.at` now takes the segment index, not a node.
  - **The writer** chained such axes into one path through that point, and named the rail of a far end by (chromosome, letter, place), so the second axis took the first one's rail. It now keeps a foreign end apart per segment (`foreignEnd`). It looks the rail up per segment (`farJoin` keyed by segment and place, `trails(…, true)` giving each path's end segments), and a synapsed end there wins over other chromosomes' axes arriving at it.
  - **Homologue lines** (`homologPaths`) broke where a homologue pairs with itself (both rails of one section, the ⚠ case). It is now followed rail by rail: each segment once per rail it runs on as, its ends the keys `homologs` gave them, joined only where an axis goes on as a rail (`xjoins`). Such a homologue runs along that section twice.
  - **Now:** 300 networks (120 with rings), 0 failures. The grouping of section rails into homologues equals the truth. Every homologue without a ring is one line. With no rings, all 2K labels are given out, distinct. Saving and reopening gives the same grouping and labels, with no warnings.
- **Shift+click joins too (2026-12-17, requested).** While a trace or axis is in progress, Shift+click went in a straight line to exactly the click and passed over everything under it, so a Shift+click on a junction left the axis loose beside it. Now the joins a plain click makes are made with Shift too, only in a straight line (`_traceStraight`, read by `tracePathBetween`, `traceAxisJoin` and `traceJoin`). That covers:
  - an axis onto a junction or ladder end with a rail free;
  - an axis onto its partner's loose end, or another loose axis end;
  - a ladder onto a loose axis end of its own trace;
  - a join onto another trace's end (within 8 px, as for a plain click).

  The trace being drawn and the middle of any trace are still passed over, and a click on the last point still finishes. With Shift that check now comes after the joins, as without it: a partner's end 5 px from the axis's last point used to finish the axis instead.
  - **Tested** with clicks through `traceClick` on the SC demo (scratch `hom_clicks.js`): an axis Shift+clicked onto chromosome 2's ladder end joins as its rail (straight to 0.0000 µm). Shift+clicks on the partner's end and on a separately traced piece's loose axis end give the same result as plain clicks. A Shift+click on empty image still places a straight point.
- **Loops (2026-12-17, requested).** A linear chromosome's axis runs telomere to telomere, also in multivalents: ring multivalents (translocation rings, *Oenothera*) are rings of different chromosomes, each still linear, and fold-back pairing still has two ends. Ring chromosomes are rare aberrations.
  - **Detection:** `homologs` follows each homologue rail by rail, as `homologPaths` does (pieces = segments and gap links once per rail, places = their end keys, merged at `xjoins`). It sets `x.loop` when there are as many pieces as places or more, i.e. a cycle. A branch is not a loop.
  - **On an edit:** `traceSnapshot` records the homologues already looping (`t._loopBase`, by name). `traceChanged` then compares, and `traceLoopAsk` asks **Keep it** or **Undo** for any new loop (`ui.confirmDialog`). Wording: one axis, or a looping bivalent when two partners close together. Undo is `traceUndo`, only if nothing was done since. It takes back just that edit, and an axis being traced is in progress again. Opening a file never asks.
  - **Marks:** the chromosome row's status ⚠ (hover names the axes), *⚠ loop* on the axis row, and a line in the warnings above the table.
  - **Tested** with pointer events on the SC demo (scratch `hom_loop.js`). An axis taken back to its own trace's first end asks. Undo restores the axis in progress with no loop; Keep it keeps the loop with all three marks. The bivalent wording shows for two partners.
- **A selected loose axis joins too (same day, reported).** With a loose axis end selected (a click near it) rather than being traced, a click on a junction of its own trace only kept it selected, Shift or not. `traceTraceClick` now treats such a selection as that axis in progress for the joins (`fromSel`): a junction or ladder end with a rail free, its partner's loose end, another loose axis end. With no join it stays selected as before.
  - **Tested** with real `pointerdown` / `pointerup` events on the slice canvas (scratch `hom_pointer.js`; earlier click tests called `traceClick` directly). Axis 3a selected, then a click or Shift+click on chromosome 4's junction: it ends there as its free rail. An axis being traced, Shift+click on chromosome 2's junction: the same.
  - **Not done:** a click on the middle of a chromosome's line making it active and numbering a trace started there. Tried and reverted: starting chromosome 4 next to chromosome 3's line numbered it 3, which in crowded nuclei would keep happening.
- **The active chromosome follows clicks (2026-12-17, requested).** `traceClick` makes the chromosome last clicked in a view the active one (`t.active`, the ✎ row). In Trace mode that is the trace being drawn or extended after the click (or, if the click finished it, the one it was), else the trace clicked. In Select (and Guide) mode it is the clicked segment's chromosome. Paint, Route and Erase leave it alone. A row click sets it as before, so whichever came last wins. Unassigned pieces don't change it.
  - **Tested** with clicks: chromosome 2 clicked → 2; row 1 → 1; Esc keeps 1; chromosome 2 clicked again → 2, and a new trace then goes to 2; a Select-mode click on chromosome 1 → 1; a Paint click leaves 2.
- **Multivalents in the table (2026-12-17, requested).** `multivalents(t)` unites the chromosomes of every homologue that runs on more than one (`x.traces`), so a partner switch or two chromosomes' axes meeting puts them in one multivalent. The table (`refreshTrace`) then lists entries:
  - a chromosome (`chromRow`, as before);
  - a multivalent (`groupRow`, "1+2", at its lowest member's place; open state under that number).
  - **Its cartoon** is `chromLayout(t, Set)`. The layout takes a set of chromosomes: a partner switch's axis then links the two chromosomes' stretches as a bubble's axes do, with one line. Synapsed blocks carry their chromosome (`k`); unpaired blocks carry a segment of each line (`ea` / `eb`, of `ka` / `kb`).
  - **Colours:** `drawBar` / `paint` colour from those data (`data-k`, `data-e`, `data-ek`): stretches by chromosome, lines by homologue (`homologColor`), on single-chromosome bars too. There an axis that goes on to another chromosome now shows its homologue's shade, as in the views.
  - **A ring of stretches** (the four arms of a cross form a cycle) is walked depth first, so the link closing it comes last.
  - **Rails, not a solid block (same day, requested: the switches were not clear).** A synapsed stretch is drawn as its two rails, abutting: `i.syn.sa` (3–6 px) over `i.syn.sb` (6–9 px). Each is coloured by `homologColor` for a segment of the stretch (`chromLayout`'s synapsed blocks carry `e`). The unpaired lines (3–5 and 7–9 px) run on from the same edges, so a homologue's shade is continuous along the bar, across partner switches too. Stretches of one chromosome are no longer merged into one block unless they share that segment (`put`). The user's swap reads [1a/1b] · 1a · [1a/2b] · 2b · [2a/2b] · 2a · [2a/1b] · 1b; single chromosomes [3a/3b], with bubbles between their stretches as before.
  - **Its row:** synapsed length summed; one cell (two columns) for the unpaired axes summed, with each in the hover. Status from `groupStatus`: the members as one trace, a switch being a split like any other. It reports `N pieces`, `branched`, `loop`, `N splits with one axis` or ok; a homologue closing into a loop wins.
  - **Eye and click:** the eye calls `traceSetShown` for each member. A click calls `traceHighlightGroup(g, how)`, which highlights all members and keeps the active chromosome if it is a member, else the lowest. Ctrl+click adds or removes them all. While a new trace is drawn, a click gives it that number.
  - **▸** shows the members (`chromRow(r, true)`, class `memrow`, indented, no ▸ of their own; their status counts only their own segments), then the homologues of all of them. Highlighting an axis opens its multivalent's row.
  - **Tested** on the user's swap (chromosomes 1 and 2, two sections each): one row "1+2". Its cartoon reads chr 1 · 1a · chr 2 · 2b · chr 2 · 2a · chr 1 · 1b, each piece in the expected colour; synapsed 4 µm, unpaired 7.10 µm, ✓. ▸ gives rows 1 and 2, then 1a, 1b, 2a, 2b. A click highlights both and keeps 1 active; the eye hides and shows both.
  - With 2b not traced into chromosome 2's second section, the row shows ⚠ "2 splits with one axis". A plain chromosome 3 stays its own row.
  - The pointer, loop, colour and random-network tests still pass. The pointer test now opens "1+2" to click row 1.
- **Lanes for a multivalent (same day, requested: end on end did not show the geometry of a swap).** `laneLayout(t, g, gap)` gives each chromosome of the multivalent a lane, drawn in SVG (`groupBarCell`: x in µm to the table's scale with `preserveAspectRatio="none"`, y in px, 10 px per lane; crossing strokes `vector-effect: non-scaling-stroke`). Lane numbers are stacked in the # column (`.lanenums`).
  - **Within a lane:** the chromosome's synapsed stretches (per chromosome, so no stretch spans two), and its own axis chains sorted as in `chromLayout`: links between two of its stretches (bubbles), forks, loose axes. Each piece of the lane is walked from an end. A stretch's two end nodes (degree 1 among its synapsed pieces) get an x and a side (L/R).
  - **Between lanes:** an axis chain whose two ends are on stretches of different lanes is a crossing. It runs from the rail it leaves (its letter) to the rail it joins (`e.to.r` at that end), and takes no room in either lane.
  - **Placing:** pieces are placed breadth first along crossings, from the first chromosome's longest piece. A crossing leaves a right end rightwards and a left end leftwards, as long as its axis. The piece it reaches is mirrored if that end would face the wrong way, then shifted so the end lands there. Pieces of one lane are then pushed apart so they never overlap, and everything is shifted to start at 0.
  - **Tested** (built from files, `hom_stress.js` `__homCase`):
    - the user's swap: lanes [1a/1b]·1b·[2a/1b] and [2a/2b]·2b·[1a/2b], with 1a crossing down and 2a up between them, an X;
    - a three-chromosome ring (1a into 2, 2a into 3, 3a into 1): three lanes and three crossings, ✓;
    - a one-way switch: one crossing into chromosome 2's rail b, ⚠ 2 splits with one axis.
  - **Not covered:** crossings that would ask for two different positions of one piece (several crossings to it) use the first; the others are drawn as longer diagonals.
- **Homologue rows under ▸ (same day, requested: inside a multivalent the chromosome numbers are unclear; the homologues are not).** ▸ now lists homologue rows only (`homologRow`), for a multivalent and for a single chromosome alike; member chromosome rows (`chromRow(r, true)`) are no longer shown.
  - **Its bar** comes from `homologStrip(t, x, H)`. That is the homologue followed rail by rail as `homologPaths` does, merged into blocks of one kind: synapsed with one partner (the other rail of that segment, `H.at`), or unpaired. It is read from the end on its own chromosome.
  - **Drawing:** a synapsed block is its own shade over its partner's (`i.syn.sa` / `sb`); an unpaired block is a 2 px line; pieces are separated by the table's gap. The bar is the colour picker of the chromosome it is named after.
  - **Lengths:** synapsed, and unpaired over two columns. ⚠ for a loop, pairing with itself, or more than one piece.
  - **Chromosome actions** for a multivalent's members are on its stacked lane numbers (`.lanenum`): a click is that chromosome's row click (highlight, active; Ctrl adds). The active one is in the accent colour. Strip widths count toward the table's scale.
  - **Tested** on a ring of three (1a into 2, 2a into 3, 3a into 1): rows 1a [1a/1b] -1a- [1a/2b], 1b [1b/1a] -1b- [1b/3a], 3a [3a/3b] -3a- [3a/1b] and so on, each 2 µm synapsed. A plain chromosome's rows read 4a [4a/4b], 4b [4b/4a]. A click on lane number 2 makes 2 active and highlighted. The click tests now use lane numbers and open the Slice view themselves, since Edit mode no longer does.
- **Esc and the view in Edit mode (same day, requested).**
  - **Esc** drops what is in progress (a trace being drawn, a half-made route, a selection, a highlight) and never leaves Edit mode; ✎ does. A second Esc used to.
  - **Entering or leaving Edit mode changes nothing about the view.** Until now, editing from 3D switched to Slice with Max projection on (`traceProjAuto`), leaving switched the projection off again, and picking Trace, Guide or Erase in 3D switched to Slice.
  - **Tested:** 3D stays 3D on entering and on picking Trace; three Esc presses clear a highlight and stay in Edit mode; a slice view's zoom and centre are the same before and after switching editing off and on.
- **Caching:** `homologsNow(t)` keeps the result on the trace until an edge object, a segment's chromosome numbers or a gap link (`on`, `user`) changes, so drawing a frame costs one comparison pass. It runs only when the trace has unpaired axes.
- **Tolerant joins on reading** (`toTrace`, traces-io.js). An axis end that is not exactly (1 nm) on another path, and not its SNT start join, gets a second look. It joins the nearest eligible path end within `JOIN_TOL` = max(0.2 µm, 4 xy voxels). Eligible ends:
  - with `-> Chromosome L rail r` in the name: the ends of L's synapsed paths;
  - with `-> Chromosome L axis y`: the ends of L's axis y, listed earlier;
  - otherwise: the ends of its own chromosome's synapsed paths.

  Never the middle of a path, and never the point the axis's other end is joined at, so a short axis can't fold back onto its own start. The edge gets the node as an extra point, so saving writes the end exactly there. Each join is listed in the trace's warnings. So is each axis end left loose although an eligible end lies within 1 µm. Dangling ends of a fork are not listed unless such an end is that close.
- **Save homologues…** (I/O tab; `writeHomologs`, `App.saveHomologsAs`). A second gzip `.traces` file, `{trace}_homologues.traces`, with one primary path per homologue: `Homologue 3a`, `Homologue 3a + 5b` after a partner switch, and `(part j)` where a homologue is traced in pieces. Each path is the homologue's segments and gap links put in order by `trails` (`homologPaths`), synapsed stretches included. It doesn't touch `trace.file` or the saved state. Reading such a file warns that its paths overlap.
- **Homologue paths…** (I/O › Tables; `exportHomologPaths`). The same lines as CSV, one row per point: `homologue, continues_as, part, point, distance_um, x_um, y_um, z_um, synapsed, on_chromosome`. At a junction node the point counts as synapsed. A gap link takes the chromosome of the stretch before it.
- **For scripts reading the main file instead:** an axis path's first point is its SNT start join (`startson` / `startsindex`). Its last point is exactly (same `xd yd zd`, 6 decimals) an end point of the path it continues into: the next synapsed part of its own chromosome, or, after `->`, the named chromosome's synapsed path or axis. Building a graph from those coincidences and the start joins connects every homologue. The homologues file saves a script that work.
- **Tested** on the SC demo:
  - `inv_test.traces` (two inversion loops, two bubbles): every homologue comes out as one line. Each length equals the Axis lengths table's total (e.g. 1b 13.724 µm), and no step exceeds 0.16 µm. Synapsed point counts match between the two homologues of each chromosome.
  - A partner switch built by hand (3a → rail b of 5, with 5a leaving that end):
    - the homologues are 3a + 5b, 3b and 5a;
    - the strokes passed to `strokeLadder` give chromosome 5 the rails 5a and 3a;
    - `Homologue 3a + 5b` is 5.398 µm, and the CSV flags its axis stretch `synapsed = 0` and the part on chromosome 5 `on_chromosome = 5`.
  - The switch's axis end moved 0.1 µm: joined, listed, and saved exactly onto chromosome 5's first point. Moved 0.5 µm: left loose and listed.
  - A bubble whose axis end was 0.12 µm off: joined, one line per homologue. The fork's dangling ends were neither joined nor listed.
  - Fiji SNT 5 (headless, `PathAndFillManager.createFromFile`) loads the main file (axes as branches of their chromosomes) and both homologue files. Its lengths equal SynaptoSnap's: 5.398, 8.624, 13.724 µm.

## Changing the voxel size keeps traces in place (2026-12-17, reported)

Reported: "when i change the voxel size, the existing traces dissapear". Trace points (nodes, edge `pts`, bridge and gap-candidate ends) are kept in µm, and `setSpacing` changed only `app.spacing`. A trace then stayed at its old µm positions: shrunk or stretched against the image, off the chromosomes, and after a change in Z on other slices, so in Slice it seemed gone. The same held for the notes placed in the image.

- **Now** `setSpacing` works out f = new / old voxel size per axis and calls `App.rescaleUm(f)`, which scales what is kept in µm so it stays on the same voxels:
  - `traceRescale(t, f)` (tracer-ui.js), for the trace being edited: its nodes, every edge's `pts` (and `length`, measured again), bridges' `pa`/`pb` and gap candidates' `pa`/`pb` (their `length` / `d` scaled as their ends' distance), and a click waiting for the next (`tip.p`). Its undo steps too: they share or keep edge, bridge and gap objects, so all of them are gathered in sets and each is scaled once; point arrays are replaced, never changed in place, since several objects can share one. The trace then counts as changed (`edits`), since its .traces file holds the old voxel size and µm. Its summary is measured again.
  - nuclei.js wraps `rescaleUm` to do the same for the other nuclei's traces and the whole image's (`N.imageTrace`), and to scale the placed notes' `at` and `label` and their undo steps (`N.pinUndo`).
  - The suggestions' reference traces (`traceRef`, `N.imageRef`, `r.traceRef`; a running one is stopped) are dropped and made again when needed. The path search's caches (`_pathCaches`, made with the old voxel size) are cleared.
  - Spots, region boxes, the line profile, labels and masks are in voxels and need nothing.
- **Tested** on the sparse demo after an automatic trace: 0.04 × 0.04 × 0.125 → 0.05 × 0.05 × 0.2 µm kept every point on its voxel (lengths grew from 33.8 to 45.9 µm, as they should), and the 3D and Slice views showed the trace on the chromosomes. A segment deleted before a change and undone after it came back on the same voxels. With the trace moved into a nucleus (whole image shown, so it was not the one edited) and a placed note, both stayed on their voxels, as did the note's undo step; selecting the nucleus showed its trace in place, marked unsaved, and the regions marked unsaved. Save then wrote `samplespacing` 0.05 / 0.2 with µm coordinates to match (x = 86 voxels, xd = 4.3 µm).
- Not changed: Crop to clipping box and binning still drop the trace (`geometryChanged`); analysis results already shown (spot distances, object measurements, the spectrum) keep the µm of the old voxel size until run again.

## 3D resolution and graphics memory (2026-12-18, reported)

Reported: "changing the resolution of the render in the render tab seems to have crashed the application". The *3D resolution* select (Render tab) called `reuploadAll`, which put every layer on the graphics chip at the new size without any checks.
- **Cause.** *Full resolution* (4 G voxels per texture) of the 6-SIM stack (2048×2048×111, 4 channels) asks for 4 × 466 M voxels × 2 bytes (R16F) ≈ 3.7 GB of textures. Auto asks for 683×683×111, about 0.4 GB.
- **The machine.** An Intel UHD 730 (ANGLE on Direct3D 11), sharing 16 GB of RAM with the 3.7 GB of image data the page already holds.
- **What failed.** Running out shows either as a WebGL OUT_OF_MEMORY error, which was never checked (black textures), or as a reset of the graphics chip (WebGL context lost). Nothing handled a reset, so the 3D view stayed dead.

What the app does now:
- **Asks first** (ui.js, the budget select's handler):
  - `App.gpuBytes(setting)` adds up `VolumeRenderer.textureBytes(layer, budget)` for every layer: R8 is 1 byte, R16F and R16UI are 2, R32UI is 4.
  - The confirm dialog shows when a setting needs more than `app.gpuWarnBytes` (1 GB) and over 1.25 × what is on the chip now (`textureBytesNow`). It gives both amounts and the texture size.
  - The user decides: *Use …* or *Keep …*. Keep puts the select back.
  - Choosing a setting clears `gpuCap`, shows a status line, and waits 30 ms so it paints, then uploads.
- **Checks each upload** (`uploadLayer`):
  - `getError` is read after the allocation, after the first slab (ANGLE can allocate there) and at the end. Errors left from before are cleared first.
  - An error deletes the texture and throws `{ gpuFull, voxels }`.
  - A lost context (at the start, or `CONTEXT_LOST_WEBGL` from `getError`) throws `{ lost }` instead, so a reset mid-upload is not taken for a full chip.
- **Steps down until it fits** (`App.reuploadAll(failed)`, also called from `upload(L)` when a single upload fails while loading):
  - It frees every texture and sets `gpuCap` to half the failed texture's voxels.
  - It uploads every layer again at `gpuBudget()` = min(setting, `gpuCap`), repeating until all fit. It gives up below 0.1 M voxels or after 12 tries.
  - A warning toast names both sizes, and the info line adds "as much as the graphics chip held".
  - The loader's box-averaged planes (`loadPlanes`) use `gpuBudget()` too.
  - The info line now refreshes after every upload. It used to check `ui.renderTab`, which never existed, so it only refreshed when the tab was rebuilt.
- **Handles a reset** (`webglcontextlost` with `preventDefault`, then `webglcontextrestored`):
  - `gpuLost` sets `glLost`, which stops `draw3D` and `upload`. It steps the setting down one notch (Full → Auto → Fast) and syncs the select through `ui.syncBudget`.
  - It covers the 3D view with `#glLost`: what happened, that slice views, tracing and saving still work, and to reload if the view does not come back.
  - `gpuRestored` builds a new `VolumeRenderer` on the same canvas, keeping the camera, projection and geometry, then calls `reuploadAll`.
  - A reset can also come from a frame that takes too long: Windows resets a graphics chip after about 2 s, which Full resolution at high Quality can reach on a built-in chip. Stepping down helps there too.

**Tested** in the built-in browser (also a UHD 730) on the dense demo nucleus:
- **A simulated chip** whose `getError` reports OUT_OF_MEMORY above 1 M voxels: Full gave 231×231×49, which failed, then 116×116×49. The toast and info line were right, and choosing Auto again cleared the cap.
- **The dialog**, with the budgets and threshold scaled down: it showed the amounts. *Keep Auto* left the select and textures as they were; *Use Full resolution* switched.
- **`WEBGL_lose_context`**:
  - loseContext at Full gave the notice, the setting went to Auto, and an error toast showed;
  - restoreContext gave a new renderer with the same camera, the textures again, the notice gone, and a drawn volume (pixels read back);
  - a second reset went from Auto to Fast;
  - a reset inside `texImage3D` during a switch did not lower `gpuCap` and gave no upload errors.

Not done: the real 3.7 GB case, which would load this PC's memory and graphics chip to the point of failure. Hidden layers still get textures, which a later change could skip.

## Analyze tab tidied; the I/O tab (2026-12-16, requested)

- **Tracing toolbar** (`ui.traceToolBar`, `TOOL_ICON` in tracer-ui.js; CSS `.tool-bar`, `.tool-ic`): the first thing in *Chromosome tracing*, replacing the ✎ Edit traces button, the *Click action* buttons and the *More tools* fold.
  - **The icons:** ✎ (edit on/off), then Trace, Erase, Select, a separator, Guide, plus Paint and Route with pieces (`tracePieces`). They are inline SVG outlines in the text colour, with no text; each one's name is its `aria-label` and its hover text says what it does.
  - **States:** editing on fills the ✎ and the click action in use (`.on`). With editing off, the click action ✎ goes back to is outlined (`.cur`).
  - **Picking a click action with editing off** sets it and switches editing on with it (`toggleTraceEdit`); with editing on, `tracePickMode` switches tools, as the old buttons did.
  - **No trace yet:** ✎ and Trace start a trace by hand (`traceStartManual`). Erase, Select and Guide are shown greyed out, so the bar does not change shape.
- **"Assemble & correct" heading removed.** Its ⓘ text (click every 2–3 µm where crowded, ±0.2 µm snap on a slice, editing from 3D, Unassign vs Erase) is now in the *Chromosome tracing* ⓘ, with what the toolbar is.
- **Idle instructions out of the panel** (`refreshTraceSelection`):
  - **Removed:** the long *Click along a chromosome to trace it…* paragraph shown while Trace waits for a click, and the idle lines of Erase, Guide, Select, Paint and Route.
  - **Moved to the hover texts** (`MODES` / `MORE_MODES`): what those lines said and the hover texts lacked, such as a click on a junction starting the strand it lacks, the max projection choosing depth, and the eraser only reaching traces near a single slice.
  - **Kept:** the line under the table still says what is going on: a trace in progress, a selected trace or segment, a route in progress, Delete mode.
- **Brackets out of the labels.** A bracketed aside became hover text, or went into a section's ⓘ.
  - **Analysis forms** (`ANALYSIS_DEFS`; OpForm):
    - **Units:** a unit is `p.unit`, shown muted after the number box (`.with-unit`).
    - **Other asides** became `p.hint`. *Intensity (for stats)* became *Intensity* with an input `hint`; *(dense data)* and *(layered data)* went into the hints.
    - **Blank-means-automatic** boxes show the placeholder *auto* (`p.placeholder`).
    - **The processing log** (`describeParams`) appends `p.unit`, and writes a blank value as *auto*.
  - **Section titles:**
    - *Nuclei (several in one image)* → *Nuclei*.
    - *Chromosome tracing (SC / filaments)* → *Chromosome tracing*.
    - *Pattern spectrum (periodicity)* → *Pattern spectrum*.
    - *Automatic tracing (experimental)* → *Automatic tracing*.
    - The asides opened each section's ⓘ.
  - **Keys** moved into the hover text: *Show notes (M)*, *✓ Done with this trace (Esc)*, *✓ Done editing (Esc)*, *✓ Done placing notes (Esc)*. The Assign to menu reads *chromosome 3 · key 3*. ＋ New chromosome shows its number without brackets. *Eraser radius (px)*, *Draw chromosomes as ladders (two axes)* and *Add as shared segment (two chromosomes lie together)* lost their brackets to the hover text.
- **The I/O tab** (was *Export*; the tab id is still `export`). Everything that opens or saves a file, in four sections:
  - **Traces & regions:**
    - **The trace** (`ui.refreshTraceIO`, `traceIOHost`): the file line, Save / Save as… / Open .traces…, and *Save as… includes unassigned pieces*. It used to sit under the tracing panel and as *Open .traces (SNT)…* at the top of the section.
    - **The regions** (`ui.refreshNucIO`, `nucIOHost`): *Import regions…* / *Export regions…* (were Import… / Export… beside Find nuclei), and *Save all traces…* (was at the foot of the Nuclei panel, with *Open trace files…*, which was merged into Open .traces… on 2026-12-17).
    - **One Open .traces… (2026-12-17, requested: "why is there both a open .trace files and open traces button on the I/O tab?").** The trace's *Open .traces…* and the regions' *Open trace files…* both called `SNTTraces.pickTraces`; the second forced `multi`. With regions they did the same; with none, *Open trace files…* put even one file in a region of its own. Now there is one button: `pickTraces` always lets you pick several, and routes as a drop does (`openFiles`): several files go to `nucOpenTraces`, one goes to `openTracesFile` (which sends it to the nuclei once there are regions, or else makes it the image's trace, or gives each a region when it lies apart from the trace shown). Its hover text says so, and no longer says "into {nucleus}", which was wrong once there were regions (a file goes to the nucleus that holds it). Tested on the demo with a picker stub: one file and no regions became the image's trace, linked to its file (the picker had `multiple: true`); two files made regions B and C, and the image's trace got region A; one more file with regions asked *Own region* / *Replace* for B and got region D.
  - **Tables** (`ui.refreshIOTables`, `ioTables`): every CSV in one place.
    - **Trace tables:** Lengths…, Trace coordinates…, Axis lengths…, saved with `saveCSV` (asks for a name and folder).
    - **Analysis tables:** Spots, Objects, Spectrum, Line profile, as downloads (`_spotsCSV`, `_objectsCSV`, `_spectrumCSV`, `_profileCSV`).
    - **Greyed out until there is a result;** the hover says where to make one.
    - **The analysis results lost their *Export CSV* buttons.** The objects table and its CSV share `_tableRows` (filter and sort), and `ui.profile` keeps the last line profile.
  - **Export CZI** and **Images & movies**, as before.
  - **When it is filled:** the parts are rebuilt with the trace (`refreshTrace`), the regions (`refreshNuclei`) and the results (`refreshAnalyzeResults`, `showProfile`). Showing the tab rebuilds them too.
- **Tested** (sparse demo, in the browser):
  - **No trace:** five icons, three greyed. The Trace icon started a hand trace with editing on, and the panel had no idle text.
  - **Switching:** ✎ off, then Select switched editing on with Select. Erase showed the eraser options.
  - **Automatic trace:** added Paint and Route.
  - **Opening a file:** `inv_test.traces` showed *Opened from inv_test.traces* and Save… in the I/O tab.
  - **CSVs:** after spots, an automatic trace, Measure, a spectrum and a line profile, every Tables button was live, and Spots, Objects (5 rows), Spectrum (128 rows) and Line profile wrote their CSVs.
  - **Labels:** no label or title in the Analyze tab has a bracket left, apart from layer names such as *ZYP1 (synthetic)*.

## Editing tools, trimmed (2026-12-16, requested)

A review of the tracing tools found a core used for tracing by hand, and a layer built for the automatic tracer, which is now the experimental, folded-away path.

- **Click actions:** Trace, Erase and Select, in that order. *More tools* held Guide, plus Paint and Route when the trace has pieces for them (since the same day they are icons in the tracing toolbar, after a separator: see below).
- **Pieces** (`tracePieces`): an automatic trace (mode other than `manual` / `imported`), any unassigned segment, or an automatic gap bridge. Paint gives out whole pieces, and Route goes through the pieces and across the gaps the automatic tracer found (`gapCands`, which a hand trace does not have). A tool in use stays shown.
  - **Gap on/off** shows with pieces or any bridge; **Unassign all** with pieces.
- **Removed:**
  - **Link mode** (`traceLinkClick`, and the `pickEnd` / `hitArc` helpers only it used). It made a straight hand link between two ends. Trace's Shift+click draws the same straight stretch, and a link was written to `.traces` as a plain straight segment anyway. Route still makes direct links where it finds no path.
  - **Clear chromosome:** deleting the chromosome's row (Edit on) does it cleanly, renumbering included.
- **Renumber by length keeps colours** (`traceRenumber`). Each chromosome keeps its colour, hidden state and open row, and being active, as when a delete renumbers (`traceCompact`). Empty rows added with ＋ go, and one undo step restores it all. Before, colours stayed with the numbers, so every chromosome changed colour.
- **Tested** (demo):
  - **A hand trace** (`inv_test.traces`) showed Trace · Erase · Select, only Guide under More tools, and Undo and Renumber by length.
  - **The automatic trace** added Paint and Route, Gap on/off and Unassign all.
  - **Renumbering:** with chromosomes 1 and 5 swapped and the short one hidden, Renumber by length made the 8.92 µm one 1 (still orange) and the 4.51 µm one 5 (still blue, still hidden). A recoloured 3 stayed red, and Ctrl+Z restored the lot.

## The chromosome table, slimmed (2026-12-11, requested)

The tracing results took most of the panel: four stat tiles, a warning box repeating the Status column, the tracer version, ten columns, and a second Axes table listing every chromosome twice. The user picked parts of three mock-ups, then trimmed further.

- **Summary line** (`.trace-sum`): `found/n chromosomes · SC µm · unassigned µm · paths`, plus `⚠ n to check`.
  - Its tooltip holds the rest: the mean length, what the unassigned length is, where the trace came from (file, drawn by hand, or the automatic tracer's track width and bridges), the tracer version, and each row's problem.
  - The warning box now holds only warnings that aren't about one row: the file's own, and forced bridges. The dense-nucleus info box and the out-of-date-engine warning stay.
- **Columns:**
  - **Eye:** `.eyebtn`, an SVG eye, crossed out when hidden.
  - **▸ #:** ▸ opens the row's axes. ▸ on the heading opens or folds all of them.
  - **Length bar** (`barCell`, `chromLayout`): the chromosome along its length, to one scale (the longest chromosome's layout).
    - **The layout** (2026-12-11, requested; it used to be all the synapsed length, then both unpaired totals tacked on at the end):
      - **Synapsed stretches** are the connected runs of synapsed segments and gap links.
      - **Unpaired axes** are followed from where they leave a stretch to the next stretch, a free end, or a junction of axes.
      - **Grouping:** axes joining the same two stretches make a bubble `{ a, b, join: true }` between them. Axes from a stretch to free ends make a fork at the node they leave from.
      - **Order:** the stretches are walked along these links from an end (preferring one without a fork), depth first. A fork sits on the side of its stretch it leaves from.
      - **Pieces** of a chromosome in several follow one another, longest first, with a small gap.
      - **Lengths** are counted as in the table, so the solid parts add up to *Syn. µm* and the lines to *Unsyn. a / b*.
      - **An inversion loop** (arm, loop, arm, with the axes crossing between them) reads synapsed · bubble · synapsed · bubble · synapsed, because the bubbles are grouped by the stretches they join, not by the nodes.
    - **Drawing:** synapsed stretches are solid. Unpaired a and b are 2 px lines flush with the bar's top and bottom edges, in the two shades.
      - **In a bubble** both lines run the whole way between its two synapsed stretches, as long as the longer axis, since both axes join them. The lengths are in the tooltip.
      - **At a fork** each line is as long as its own axis, to its free end.
      - **Fixed 2026-12-16 (reported):** a bubble used to draw each axis at its own length, so the shorter one stopped before the next synapsed stretch and left a gap. Seen on chromosome 3 of 6-SIM Processing-06, an inversion loop whose second bubble has a 3.14 µm and b 2.60 µm.
    - A chromosome not traced yet shows a small outline in its colour (`i.stub`).
    - **It is the colour control**: a `<label>` over an invisible `<input type="color">`, replacing the colour square. A click opens the picker and a right-click goes back to the palette; neither selects the row. While picking, the bar repaints live (`paint`).
    - **Tested:**
      - `inv_test.traces` (inversion loops): chromosomes 1 and 2 read synapsed · bubble · synapsed · bubble · synapsed; 3 and 4 synapsed · bubble · synapsed.
      - `up_split_test.traces`: chromosome 1 synapsed · bubble · synapsed (its second part); 2 synapsed · fork.
      - `up_split_test2.traces`: forks at the end, one with only axis a traced.
  - **Syn. µm, Unsyn. a, Unsyn. b:** always shown.
  - **Status:** ✓, ⚠ (the status in its tooltip) or ○ (not traced).

  %, Gaps, Ends and the segment count moved to the row's tooltip.
- **No Segs column.** Its dropdown is gone; the segment order (`segmentOrder`) stays:
  - `[` / `]` (`traceStepSegment`) step through the segments of the chromosome whose row was last clicked (`ui.segChrom`). `]` starts at its first and `[` at its last when none is shown.
  - Clicking the *none* row shows the longest unassigned piece, then `[` / `]` go through the rest.
  - The line under the table (`syncSegMenus`, now computed from `segmentOrder` alone) says which one is shown.
  - `traceSelectSegment` lets go of a row highlight, so Delete then takes only that segment, not the whole chromosome.
- **Axis rows** (`tr.axrow`) replace the Axes table: `homologs(t)` grouped by the chromosome each axis starts in (`x.k`).
  - Each is one indented cell (`td.axname`, colspan 6) with its colour (`.axcol`, its rail shade) and name, plus ⚠ when it pairs with itself. Its lengths and partners are in its tooltip.
  - A click highlights the axis as before, and an axis highlight opens its chromosome.
  - `homologs` runs only while a row is open. Which rows are open is kept on the panel (`ui.traceOpen`) across refreshes.
- **The active chromosome in the table** (2026-12-11, requested). The number buttons under *New traces get chromosome* are gone, and the table sets the active chromosome instead (`t.active`, where new traces and Paint go):
  - **Marked:** the active row has an accent edge and ✎. The panel names it on one line: *New traces go to* / *This trace is* (a new trace being drawn) / *Paint gives segments to*.
  - **A row click** (`traceHighlight`) highlights the row and makes it active, as before. A plain click while a new trace is being drawn (`traceDrawingNew`: a start point, or a fresh trace that has not joined another) also gives that trace the number, through `traceDigit(k, …, button)`, which is what the number buttons did.
  - **The none row** is a row like the others. It is always there (at first only in Edit mode or with unassigned pieces, which hid it while not editing; changed 2026-12-11, reported). A click highlights the unassigned pieces and makes "no chromosome" active, so new traces are unassigned. `[` / `]` step through them, and Delete (Edit on) deletes them.
    - In highlights, 0 stands for the unassigned pieces (`inChroms`), not for "no second chromosome". Without that, every unshared segment would have matched.
  - **＋ New chromosome** (`traceNewChromosome`): the lowest number with no segments (`traceFreeNumber`) becomes active. A new trace being drawn takes it too. It does not change the mode or switch editing on.
  - **Select mode:** an *Assign to* menu (chromosomes with segments, *none*, *a new chromosome (N)*) and Delete. Keys 1–9 and 0 still assign, and Shift or the tick still makes a shared segment.
  - **No empty to-do rows:** the table lists the chromosomes with segments, plus those added with ＋ New chromosome or a number key (`t.added`). Added rows stay, empty, until traced or deleted. The expected number `t.n` is only in the summary line, and `t.gone` no longer affects the table (it is kept for undo).
    - **The active chromosome no longer adds a row** (fixed 2026-12-16, reported). The table used to show the active one while it was empty.
      - **What happened:** 6-SIM Processing-06's trace has no chromosome 1, and 1 is active by default, so an empty row 1 showed. Clicking another row made that one active and row 1 vanished, which looked like a deletion after pressing Delete with editing off (Delete had done nothing). Pressing 1, or ＋ (1 being the lowest free number), brought it back.
      - **Now:** the panel line still names the active chromosome (*New traces go to: chromosome 1*), but only `t.added` and segments decide the rows.
      - `traceCompact` remaps `t.added` with the rest, and the undo step restores it.
    - **The ✎ no longer shifts the bars** (fixed 2026-12-16, reported). The ✎ is now on every row, hidden except on the active one (`.actmark.off`), so the # column keeps its width. Before, *none ✎* widened it by 15 px when none was clicked, and every bar moved right and shrank.
    - **Tested** on the shifted copy of 6-SIM Processing-06's trace:
      - **No empty row 1 on load,** and clicking rows, Delete with editing off, and entering Edit mode left the rows alone.
      - **Bars:** clicking none or another row left every bar in place (823.1 px, 45.5 px wide).
      - **Adding:** ＋ added row 1 and key 7 added row 7. Both stayed when other rows were clicked. Deleting row 7 took it away, and Ctrl+Z brought it back.
  - **Tested** (sparse demo, automatic trace):
    - **Rows:** 1–5, *none*, *＋ New chromosome (6)*; row 1 marked active.
    - **Clicks:** a row click on 3 made it active and the panel line followed. ＋ added an empty row 6, marked active. The *none* row made new traces unassigned and lit only the unassigned pieces.
    - **A trace being drawn** took 2 from row 2, 6 from ＋, and none from the *none* row.
    - **Assign to:** *a new chromosome (6)* moved a segment to 6, and *none* unassigned it.
    - **Delete** on the *none* row removed the 2 unassigned pieces and left 1–5 as they were.

- **Tested** (sparse demo with `up_split_test.traces`: chromosome 1 split, 2a going on into chromosome 3):
  - The columns and axis rows were right.
  - **Colour:** a click on a bar didn't select the row. Picking red repainted the bar live (synapsed `#ff0000`, axis a its lighter shade) and stored `t.colors[1]`; a right-click cleared it.
  - **Highlights:** axis 2b highlighted.
  - **Stepping:** after a row click, `]` showed segment 1 of 4 and then 2 of 4, and let go of the row highlight.
  - **Fit:** the table fit a 340 px panel with no sideways scroll.

## Loading speed

**How a file is loaded (2026-11-27).** After the header is read, the planes of the selected scene, time point, channels and Z range are decoded by a pool of background workers: one fewer than the processor cores, at most 8 (`App.loadPlanes`, `CZIReader.plan` / `decodePlane`). Each worker reads whole planes straight from the file, so reads and zstd decompression run in parallel. While it has a plane in hand, each worker also:

- takes the plane's min and max (the layer's range, so no full min/max pass afterwards);
- counts every value of 8/16-bit data (the layer histogram, exact, instead of sampling the volume afterwards);
- keeps a running max projection along Z per channel (merged at the end; used by Slice's max projection and to pick the ZYP1 channel);
- when the 3D texture has to be reduced to fit the GPU budget, makes a box-averaged copy of the plane for it.

The result is identical to the single-worker loader: checked voxel for voxel on the 1804 and 1805 stacks at full resolution, binned 2×, and for a Z range with two channels. The ranges, histograms and projections were also identical. A reduced 3D texture differs from the old one by at most one half-float step (rounding of the box means).

**Loading animation (`js/loader.js`, 2026-12-08, requested).** While the planes are decoded, the views are covered by a stylised pachytene bivalent drawn like the app icon (its S, axes, filaments and colours). The two axes pair up from both ends at once, with filaments closing behind the two fronts, and gold HEI10 foci load along the synaptonemal complex and then coarsen to one to three crossover foci.

- **The coarsening** is a small simulation, new for every load (`Hei10Loader.simulate`). 14 foci exchange HEI10 with their nearest neighbours, down the difference in chemical potential (μ = c^−1/3), so big foci drain small ones (Ostwald ripening). It runs until K foci remain: 1, 2 or 3, about 10, 72 and 18 % of the time over 300 runs. It takes about 3 ms.
- **It follows the load:** pairing takes the first ~29 % of the decoding and coarsening ends as decoding ends (`LoadAnim.progress`, fed from `App.loadPlanes`). The animation eases toward the load fraction, so uneven progress does not make it jump.
- **When it shows:** only if decoding takes over 200 ms (small files do not flash it). It stays up through "Preparing the views…". Once the volume is shown (`App.showLoaded`), it finishes: coarsening catches up, the crossover foci pulse, and then it fades out (0.35 s), about 1–1.5 s in all. Clicks already go through to the views meanwhile. It is removed at once on cancel or error, and fades after 3 s anyway if its frames stall (window in the background).
- **Its own clock:** each frame advances the animation by at most 50 ms, so while the window is busy (the volume going to the GPU) it pauses instead of jumping past the pulse (2026-12-11, fixing a pulse that never showed).
- **Reduced motion** (the system setting): the final frame, still.
- Small sizes follow the icon's levels of detail (no filaments, thicker axes, below ~56 px).

**GPU upload.** A layer's 3D texture is filled with one call up to 64 M voxels (slabs above that), instead of one call per slice. The uploaded values are bit-identical to before. A channel's ZYP1 score is computed from its max projection; images over 1.5 M pixels are max-pooled first.

**Retina / 2× screens.** The volume is ray-marched at up to 1.5 pixels per CSS pixel (44% fewer pixels than 2×); the overlay with lines and text stays at full density.

**Measured** (cold start in Microsoft Edge, headless, on a PC with Intel UHD 730 graphics and 12 cores):

| File | Before | After | Longest freeze, before → after |
|---|---|---|---|
| 1804 processed crop (51 MB, 361×441×40×4) | 2.6 s | 0.7 s | 1.7 → 0.35 s |
| 1805 processed (46 MB, 294×320×61×4) | 2.7 s | 0.7 s | 1.2 → 0.3 s |
| 1805 SIM (3.2 GB uncompressed, 2560×2560×61×4, full resolution) | 64 s | 13 s | 56 → 3.7 s |

For the 3 GB stack the old time went on reducing the 3D textures (29 s), projecting and scoring channels (19 s) and min/max (7 s), all on the main thread. Now about 8–10 s of the 13 s is reading and copying the 3.2 GB; this machine's browser reads a file at about 0.6 GB/s from one reader and 1 GB/s from eight. Not measured on a Mac.

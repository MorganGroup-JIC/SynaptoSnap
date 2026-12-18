# SynaptoSnap

Visualise and annotate synaptonemal complexes of Arabidopsis male meiocytes at pachytene in 3D-SIM `.czi` files.

SynaptoSnap runs in Edge (or Chrome) on your own computer. It needs no internet connection, and your files are never uploaded.

## Getting started

1. Double-click **`SynaptoSnap.bat`**.
2. The first time, SynaptoSnap opens in an Edge tab. Click **Install app** in its header. It then has its own window and a Start-menu entry; right-click its taskbar icon to pin it. From then on `SynaptoSnap.bat` opens the installed app, and the pinned app also starts on its own, offline.
3. Click **Open CZI…** or drag a `.czi` file onto the window. While a large file is decoded, an animation of HEI10 coarsening along a pairing bivalent follows the load: the crossover foci are left when it is done. To try things out, **Demo volume** makes synthetic test stacks: a dense SIM-like pachytene nucleus, a sparse one, or a Turing pattern.

**Online:** the same app runs at <https://morgangroup-jic.github.io/SynaptoSnap/>. Open it in Edge to use it without the files, or click **Install app** there to install that copy instead; it then updates by itself whenever a new version is published. It still runs on your computer, and files you open are never uploaded.

Press **H** in the app for the quick guide and all keyboard shortcuts.

Opening `index.html` directly in Edge also works, but it can't be installed that way (and its taskbar icon is blurry).

## What it reads

| | Supported |
|---|---|
| Compression | uncompressed, zstd, zstd with hi/lo byte packing, JPEG |
| Pixel types | Gray 8/16-bit, Gray 32-bit int/float, Gray64, BGR 24/48/96 (split into R, G, B layers) |
| Dimensions | Z-stacks, channels, scenes, time points, tiled mosaics (stitched by stage position) |
| Metadata | voxel size, channel names/colours/wavelengths, objective & NA, display settings |

If the file's voxel size is wrong, set it under **File info** (left panel) and click **Apply**. Traces and notes placed in the image stay where they are on the image, and their lengths are measured again with the new size. The traces then count as unsaved, so the next save writes the new voxel size.

Files with several scenes or time points, or very large files, open a dialog where you pick the scene, time point, channels, a Z range and optional XY binning (with a memory estimate).

**Not supported:** JPEG-XR and LZW compression. Re-save from ZEN with compression *None* or *Zstd*.

## Viewing

- **Views:** 3D, Slice (with a Z slider) and Ortho (XY/XZ/YZ + 3D). Keys `1` `2` `3`. **Max projection**, beside the view buttons, shows maximum projections instead of single slices: in Slice through all Z; in Ortho in every pane, each through its own depth (XY along Z, XZ along Y, YZ along X). Slice and Ortho each keep their own setting. In Ortho the three slice panes move together: one scale, XY and XZ lined up in x, XY and YZ in y, so zooming or panning one moves the others.
- **Depth** (Slice and Ortho; the **Depth** switch beside Max projection, or `D`) gives one channel, the ZYP1 channel by default, a sense of depth while you label:
  - **On a single plane** the plane is drawn as usual (in white, or in the channel's own colour). Where the plane is dark, faint ghosts of the nearby planes show what lies just above (pink by default) and below (cyan by default), so you can see where a track is heading before you click.
  - **With Max projection on** the projection is coloured by depth instead: blue for the lowest tracks, through green and yellow, to red for the highest. The colours span the depths the tracks actually cover; the key in the corner gives the range in µm.
  - **Settings** (the **▾** next to Depth): the channel; the plane in white or in the channel's colour; the **ghost colours** for above and below (**⇄** swaps them, **↺** goes back to pink and cyan); the **range** (how far above and below to look, in µm); the ghosts' **strength**; and an **attenuation curve** for how much each nearby plane counts. Drag the window by its title to move it out of the way; it opens there again until you double-click the title, which puts it back under the **▾**.
    - Drag a point on the curve to change it, double-click to add a point, double-click a point to remove it. The stems show the planes actually used, and the line under the curve reads out the distance and weight under the pointer.
    - **Smooth**, **Linear**, **Nearest** and **Flat** set both sides at once. Untick **Same above and below** to shape the two sides separately; **Below only** and **Above only** switch one side off.
    - **Colour the max projection by depth** turns the coloured projection off and on.
  - In Ortho each pane looks along its own axis (XY along z, XZ along y, YZ along x). Only planes inside the clipping box count. The settings are remembered.
- **Channels** (left panel): a histogram with draggable min/max, the **Auto**, **Auto+**, **Peak–max** and **Min–max** buttons, gamma, opacity and colour maps. Channels of an opened file start at Peak–max: from the histogram's peak (the background level) to the maximum, so the background is black and nothing bright is clipped. Values clipped at either end of the range (such as zeros after SIM reconstruction) are not taken as the peak. Layers made by processing start at Auto.
- **Channel labels** (Layers): the chip on each channel's row says what it shows. Click it to pick **ZYP1**, **ASY1**, **HEI10** or **DAPI**, **No label**, or **＋ New label** to type a label of your own (such as SYCP3).
  - The menu says which channel has each label now and its excitation wavelength. A label is on one channel at a time: picking one another channel has moves it.
  - Chromosomes are traced, and nuclei found, on the channel labelled ZYP1; after a split, unpaired axes follow the ASY1 channel. Layer menus (such as Trace on) show the labels after the names.
  - Labels you add are offered for every image from then on (the × beside one stops offering it). Which channel has which label belongs to the image: a new file starts with none, and nothing is guessed. They are saved in the image's regions file when it has regions or notes, and come back with it.
- **3D rendering** (Render tab): MIP, attenuated MIP, translucent blending, iso-surfaces, MinIP or average, with up to 6 layers plus one labels layer. Very large stacks are reduced for the 3D display only; slices, processing and export always use the full data.
  - **3D resolution** (Render tab) sets how far: Auto, Full resolution or Fast. The line under it gives the 3D volume's size and the graphics memory it takes.
  - A setting that needs much more graphics memory (over 1 GB) asks first and says how much. Full resolution of a 2048×2048×111 stack with 4 channels needs about 3.7 GB, more than most built-in graphics chips can hold.
  - If the graphics chip runs out, the 3D view drops to a size that fits and says so.
  - If the chip resets (the 3D view goes blank with a notice), the 3D view restarts by itself one setting lower. Slice views, tracing and saving keep working meanwhile.
- **Clipping:** a box (X/Y/Z min/max) and a clipping plane, in the Render tab. The box hides everything outside it in every view: 3D, Slice, Ortho and the max projection (which then covers only the box's Z range); traces and spots outside it are hidden too. The 3D view turns around the middle of the box and zooms to it (a zoom you set yourself is kept; R or a double-click frames the box again). Slice and Ortho frame the box (double-click a view to frame it again), and the slice cursor moves into the box when it would fall outside. It also sets the region the Analyze tab works on (see [Analysis](#analysis-analyze-tab)).
- **Mouse:** drag rotates (3D) or pans (slices); `Shift`- or right-drag pans 3D; the wheel zooms 3D or changes the slice; `Ctrl`+wheel zooms slices; double-click resets the view. `Space` turns auto-rotate on and off.
- **Pictures and movies:** PNG snapshots at 1×, 2× or 4× resolution, and a 360° turntable video (WebM).
- **Arranging the window:** drag the thin line between a side panel and the views to resize the panel, or click the small arrow tab on that line to hide it. In Ortho, drag the lines between the panes (or the dot where they cross) to resize them. Double-click a line to go back to the default. The layout is remembered.
  - The panels adapt to their own width. In a narrow panel the forms tighten, the chromosome table drops its % and then its Ends column, and at the narrowest labels go above their controls.
  - In a small window the header drops the Morgan Group link first (it is also in the quick guide, `H`), then the version number, then the app's name, keeping the icon.

## Processing (Process tab)

Every operation makes a **new layer**, so your original data is never changed. Each layer keeps a record of how it was made, and the session log can be copied or saved.

| Group | Operations |
|---|---|
| Denoise & smooth | Gaussian (σ in µm), median, mean, unsharp mask, Richardson–Lucy deconvolution |
| Background & intensity | rolling-ball/top-hat or Gaussian background subtraction, CLAHE, depth-attenuation correction, invert/log/sqrt/gamma/normalise/clip/scale |
| Feature enhancement | difference of Gaussians, Laplacian of Gaussian, Hessian filter for filaments, blobs or sheets (with Z-elongation correction), edges, local variance, distance transform |
| Segmentation | global threshold with **live preview** (Otsu, Li, Triangle, Yen, IsoData, MaxEntropy, Mean, percentile, manual), hysteresis, local/Sauvola, morphology in µm, fill holes, size filter, 3D skeletonisation, labelling, watershed splitting |
| Combine | layer arithmetic & logic (A−B, ratio, AND/OR/XOR…), apply mask, labels → mask/boundaries |
| Whole volume | crop to the clipping box, 2×2 or 2×2×2 binning |

Long operations show a progress bar; **Esc** or **Cancel** stops them.

**Thresholding SIM data:** most voxels of a SIM reconstruction sit at the floor value, so *Triangle* and *Mean* pick far too low a level (they select most of the nucleus). Use *Otsu*, *IsoData* or *Yen*, ideally on a ridge-filtered image.

## Analysis (Analyze tab)

**Region:** analyses look only inside the clipping box, and their results stay in whole-image coordinates. A card at the top of the Analyze tab shows which region is in use (the nucleus, the clipping box or the whole image) with its X, Y and Z range and size; its ⓘ has the details, and **Use whole image** resets the box. (Process › **Crop to clipping box** is different: it cuts every layer down to the box for good.)

- **Several nuclei in one image:** see [Several nuclei in one image](#several-nuclei-in-one-image).
- **Chromosome tracing:** see [Tracing chromosomes](#tracing-chromosomes).
- **Spot detection:** finds bright, roughly round spots. Reports the count, nearest-neighbour distances and the Clark–Evans regularity index R (≈ 1 random, > 1 regular). Can also make a labels layer of spheres.
- **Object measurements:** volume, surface, size, shape, centroid, bounding box, edge contact, nearest-neighbour distance and intensity statistics for every labelled object. Sort and filter the table, click a row to go to the object, and keep only the filtered objects as a new layer.
- **Pattern spectrum:** the dominant spacing of a pattern (in µm) and whether it is stripes (orientation ≈ 1) or spots/labyrinths (≈ 0).
- **Line profile:** drag on the XY slice (`Shift` for a straight line) to sample every visible channel.

Every result table saves as CSV from the **I/O** tab, under **Tables**. Units sit after each number box; hover over a setting for what it does.

## Several nuclei in one image

A field with many nuclei gets **one region per nucleus**, each with its own trace and its own `.traces` file. Everything is in **Analyze › Nuclei**.

- **Channels:** label them in Layers first (see [Channel labels](#viewing)): nuclei are found on the channel labelled ZYP1.
- **Find nuclei** proposes a region around each whole, clean nucleus, from the max projection of the channel labelled ZYP1 (else ASY1, else the most line-like channel). It takes 1–3 s on a 2048 × 2048 × 111 stack. Its depth is set from where the nucleus's signal is.
  - Each region holds one nucleus only. Its margin (up to 0.6 µm) is cut back on any side where it would take in another nucleus's tracks.
  - It is conservative, so it leaves out:
    - nuclei cut by the image edge;
    - smeared or damaged ones (tracks spilling out, tails sticking out);
    - fragments, and touching nuclei it cannot tell apart;
    - nuclei whose box can't be cut down to them alone, because part of a neighbour lies inside their own outline's box (touching or interlocking nuclei).
  - What it left out is shown dashed red in Edit regions, with the reason. Click one to select it: its ✓ button (or `Enter`) makes it a region, with its depth set automatically; its ✕ button (or `Delete`) removes it from the list.
  - Running it again replaces only earlier proposals you have not changed or traced.
- **✎ Edit regions** shows the whole image with every region:
  - drag on the XY view to draw a new one, which gets its depth automatically;
  - drag a region to move it, or its edges and corners to resize it;
  - in Ortho, the XZ and YZ panes show the same boxes from the side: drag a box's top or bottom edge there to set its depth (it starts at the automatic one). Clicking a region moves those panes through its middle;
  - click one to select it;
  - the selected region has a ✕ button beside its corner (or press `Delete`) to delete it; `Ctrl+Z` undoes, and `Esc` (or the button) is done.
  - the 3D view (and Ortho's 3D pane) shows the regions as wireframe boxes, here and whenever the whole image is shown;
- **Pick a nucleus** by clicking its row, or with `N` / `Shift+N`.
  - The clipping box moves smoothly to it, and its trace becomes the one shown and edited. The trace of the nucleus you left is kept with it.
  - With a nucleus selected, the clipping box sliders (Render tab) change its region. Double-click a name to rename it.
- **See every traced nucleus at once:** click **Whole image** at the top of the list.
  - Every nucleus's trace is drawn as it is when selected: ladders with both rail shades, unpaired axes in their own shade, end dots and split rings.
  - This shows in all the views: XY, XZ and YZ (away from the slice they fade, as usual) and 3D, together with the *Chromosomes · nuclei* labels.
  - These traces are only shown here. To edit one, pick its nucleus.
- **Tracing in a nucleus:** the automatic trace and tracing by hand both work inside the selected nucleus's region.
  - All nuclei's chromosome labels share one layer, *Chromosomes · nuclei*, each in its own region, so a big stack does not get a whole-image layer per nucleus.
  - Overlapping regions keep each other's labels.
- **Save all traces…** (I/O tab) writes each nucleus's trace to its own file, `<image>_<nucleus>.traces`, in a folder you pick. Each trace is then linked to its file, so **Save** (`Ctrl+S`) on a nucleus writes back to it. The files are ordinary SNT files.
- **Open .traces…** (I/O tab) takes one `.traces` file or several. Several files, or any file once there are regions, go to the nuclei:
  - Each goes to the nucleus whose region holds most of its chromosomes, whichever nucleus is selected; a region is made around a file's paths where there is none. A region grows a little where its trace sticks out of it, so none of the trace is cut off.
  - Two files of one batch never go to the same nucleus: the second gets a region of its own.
  - A file landing in a nucleus that already has another trace (or this file's trace with unsaved changes) asks first: **Replace** it, or give the file **its own region**.
  - One file with no regions becomes the image's trace (see below).
  - `Ctrl+O` and dropping files on the window do the same.
- **The order does not matter:**
  - **Opened before Find nuclei:** a trace is taken as a nucleus you have given, and is never left out. Once Find nuclei, Import regions… or a region you draw brings regions, it joins the region holding at least half of it (which grows to hold all of it), or else gets a region of its own around it. That holds even where Find nuclei found nothing there or left that nucleus out. Proposed regions it mostly covers are dropped, since the trace says that is one nucleus.
  - **Two traces before Find nuclei:** with no regions yet, a second trace file that lies apart from the trace shown (another nucleus) does not replace it. Each gets a region of its own. A file in the same place still replaces the trace shown, as before.
- **Save (`Ctrl+S`) saves the regions and notes too**, as `{image}.regions` (a small JSON file: names, boxes in voxels and µm, the channel labels, each region's trace file, and all notes), whenever that file does not exist yet or they changed since it was saved. So do Save as… and Save all traces…. It goes back to the file it came from, or else where you choose (the dialog opens beside the image). With no trace, `Ctrl+S` saves just the regions file.
- **Export regions… / Import regions…** (I/O tab) save the regions file anywhere (the dialog opens beside the image) and load one. Import also reads the `_regions.json` files of earlier versions, and `Ctrl+O` or a drop opens a `.regions` file too.
- **Open an image with all its files at once:** select `Experiment.czi`, `Experiment.regions` and its `.traces` files in File Explorer and drag them onto the window together (or pick them all in **Open…**). Whatever the order, the image opens first, then its regions and notes, then each trace in its nucleus. In Chrome and Edge, Save then writes back to those same files. (A web page cannot look in the image's folder by itself, so the files it needs come in with it.)
- **Notes:** open **▸ Notes** under the list (it starts folded; it shows ✎ when there is text, and how many notes are placed in the image), select a nucleus and type in the box (stage, quality, anything to come back to); with no nucleus selected the box holds the whole image's notes, as one nucleus the size of the volume. They are saved in the regions file (with Save, or Export regions…), so the `.traces` files stay exactly as SNT reads them. Closing the page asks first if they are not saved.
- **Notes in the image:** **＋ Place notes in the image**, then in the XY view (Slice, or Ortho's XY pane) click the point a note is about (as you would place a trace point; on a max projection it lands at the brightest depth), then where its text should go, and type (`Enter` keeps it, `Shift+Enter` for a new line). A line joins the point to the text box. Notes show in the XY view and in 3D, but not in Ortho's XZ / YZ panes, where they would cover the side views.
  - With the tool on, drag a note's box or its point to move it, double-click the box to edit the text, `Delete` removes the selected note, and `Ctrl+Z` undoes. `Esc` or the button again finishes.
  - A note belongs to the nucleus whose region holds its point, or to the whole image. Each nucleus's notes are listed under its notes box; click one to go to it.
  - Notes are hidden at first. `M` (or **Show notes**) shows or hides them all, as `T` does the traces; placing notes shows them.
  - Importing replaces the regions. Each trace goes with the new region that holds it (else one of the same name), and a region whose trace matches none of the new ones is kept.
  - Regions from an image of a different size are placed by their position in µm.
- Closing the window asks first if any nucleus's trace has unsaved changes.

## Tracing chromosomes

Tracing is done by hand first; the automatic trace is experimental and folded away at the bottom of the section (below).

### Tracing and editing by hand

In the Analyze tab, **Chromosome tracing** starts with a toolbar of icons; hover over one for what it does. **✎** (or the Trace icon) starts a trace by hand; once there is a trace, ✎ switches editing on and off, and the icons after it are the click actions. Click the chromosome's row in the table (or **＋ New chromosome** at its foot) and click points along it with Trace; the stretch between clicks follows the image. Click near a trace's end first to extend it, or click two traces' ends to join them. If you run the automatic trace later (also while you draw), your drawn traces keep their numbers and its pieces come in unassigned, for you to paint.

SynaptoSnap assumes 5 chromosomes unless told otherwise (N in the automatic tracing form; an opened `.traces` file with more sets more). Each chromosome gets a colour and a number. One line above the table sums up the trace: chromosomes traced, SC length, unassigned length, and how many need checking (hover it for more). Each row of the table has:
- an **eye** to show or hide the chromosome;
- its number, with **▸** to open its axes: one indented row per axis (1a, 1b…) with its colour and name, which you can click to highlight it (hover for its lengths and partners);
- a **bar** to scale, drawn along the chromosome in order: a synapsed stretch as its two rails, a over b, each in the shade of the homologue on it (the lighter and darker shade of its colour, or another chromosome's after a partner switch), and where its axes are apart, a and b as thin lines going on along the top and bottom edges. An unpaired stretch in the middle sits between the synapsed stretches on either side, with both lines running the whole way across it (as long as the longer axis; the lengths are in the Unsyn. columns and the tooltip). A fork at an end sits at that end, each line as long as its axis, so an inversion loop reads synapsed · apart · synapsed · apart · synapsed. A chromosome in pieces shows them with a small gap; one not traced yet shows as a small outline in its colour;
- three lengths: **Syn. µm**, **Unsyn. a** and **Unsyn. b**;
- a status: ✓ one path with two ends, ⚠ to check (hover for why: `branched`, `loop`, `2 pieces`…), ○ not traced yet.

Hovering a row also gives its segments, gaps, ends and share of the total. The table lists the chromosomes traced so far, and any you add with **＋ New chromosome** or a number key (empty until traced; they stay until deleted). The expected number is in the summary line (*7/8 chromosomes*). Below them come the *none* row for unassigned pieces (always there: click it to make new traces unassigned) and **＋ New chromosome**.

**Colours.** Click a chromosome's bar to pick another colour for it. Its lines, both shades of its axes and its part of the Chromosomes layer follow, in every view. The colour is saved with the traces, as the path's colour in the `.traces` file, and comes back when the file is opened again. Right-click the bar to go back to its usual colour.

**Highlight and delete.** Click a row of the chromosome table to highlight that chromosome in white in every view; open a chromosome with ▸ and click one of its axis rows to highlight that axis. To highlight several chromosomes, `Ctrl+click` adds a row (or takes it out) and `Shift+click` selects a range of rows.
- **Deleting:** with **✎ Edit traces** on, in any mode (Trace, Erase…), `Delete` deletes whatever is highlighted in white:
  - **A chromosome:** its segments (a segment shared with another chromosome keeps that one) and its row in the table.
  - **An axis:** its unpaired stretches (its synapsed part belongs to both homologues).
  - **A segment** shown with `[` / `]` (see below), or picked in Select mode.
  - **In Trace mode, the trace you clicked to extend.**
  - A chromosome left with no segments also goes, and **the ones above it move down a number to close the gap, keeping their colours** (delete 3 of 8: 4–8 become 3–7). Hidden chromosomes stay hidden under their new numbers. Erasing a whole chromosome with the Erase tool does not renumber, so you can erase one and redraw it.
- **Nothing highlighted:** `Delete` picks the Erase tool.
- **Edit off:** `Delete` deletes nothing.
- **After a delete:** the click action stays as it is, so you go on tracing. `Ctrl+Z` brings back the chromosome, its row and the old numbers.
- **Letting go:** click the row again, or press `Esc`.

**In a nucleus** (Analyze › Nuclei): the trace shown belongs to the selected nucleus, and Save writes its own `.traces` file; the other nuclei keep theirs.

**The active chromosome** is where new traces and Paint go. It is marked in the table with an accent edge and ✎, and named in the editing panel (*New traces go to: chromosome 3*). To change it:
- **click a row** (the *none* row: new traces get no chromosome, muted);
- **＋ New chromosome** at the foot of the table adds the lowest free number and makes it active, ready to trace;
- **or press `1`–`9`** (`0`: none);
- **or click a chromosome in a view.** The chromosome you last clicked becomes the active one, until you click another row in the table. That means a Trace-mode click near its end or a junction (to select, extend or join it, or start an axis there), a `Shift`+click anywhere along it, or a Select-mode click.
  - A plain click on the middle of a line in Trace mode places a point, as in SNT, so the active chromosome stays as it is.
  - Paint and Erase leave it as it is too.

While a new trace is being drawn, clicking a row (or ＋) gives that trace the row's number. In Select mode, **Assign to** (or `1`–`9`, `0`) moves the selected segment to a chromosome, to *none*, or to a new one. Then choose a click action from the toolbar. Picking one with editing off switches editing on with it; with editing off, the outlined icon is the one ✎ goes back to.

| Click action | What it does |
|---|---|
| **Trace** (default) | Click points along a chromosome; the stretch between clicks follows the image. `Shift`+click goes in a straight line, for example to join two ends across a gap. A `Shift`+click near a junction or another trace's end still joins it there, just in a straight line. See below. |
| **Erase** | Drag to erase the part of a trace under the brush, or click to erase a whole trace. A dashed circle shows the brush. Set its size with *Eraser radius* or `Shift`+scroll; it is remembered. With nothing highlighted, the `Delete` key picks Erase. |
| **Select** | Selects a segment or gap: **Assign to** or `1`–`9` assigns it, `0` unassigns it, *Synapsed / Axis a / Axis b* says what it is, `Delete` removes it, `B` turns a gap link on or off. |
| **Guide** | Drag along the true course of the current chromosome in an XY view; it is re-traced from the image within the shaded band. For dense patches where clicks jump between tracks. |
| **Paint** (with pieces) | Gives a whole piece to the current chromosome: an automatic confident track, or an unassigned piece (`Alt`+click: one segment only). |
| **Route** (with pieces) | Click along a chromosome every few µm; the straightest path through the existing pieces between clicks is assigned, across the gaps the automatic tracer found. |

Paint and Route, and the **Gap on/off** and **Unassign all** buttons, appear only when the trace has pieces to work with: an automatic trace, unassigned segments, or automatic gap bridges. A trace drawn by hand has none of these, so its toolbar shows just Trace, Erase, Select and Guide. (*Link* and *Clear chromosome* were removed: Trace's `Shift`+click draws the same straight join, and deleting a chromosome's row clears it.)

`Esc` drops what you are in the middle of (the trace being drawn, a selection, a highlight). It never leaves Edit mode: click ✎ to stop editing. Switching editing on or off never changes the view (3D, Slice, Ortho, Max projection, zoom). `Ctrl+Z` undoes in every mode.

**Tracing by clicking (Trace).** This works like Fiji's SNT.

- **New trace:** click along a chromosome. The first click sets the start; each further click adds a stretch. New traces get the active chromosome (the row marked ✎).
- **Extend a trace:** click near one of its ends (shown as dots), then click where it should go.
- **Join two traces:** click near an end of one, then near an end of the other. They are joined along a path through the image, and the result takes the number of the active chromosome (the ✎ row). That is the trace you clicked, drew or extended, unless you clicked a row since. Two pieces of one chromosome keep its number. An unassigned piece takes the other's number unless the active chromosome is one of the two. `Shift`+click selects a trace anywhere along it.
- **Finish:** `Esc`, `Enter`, a double-click (its first click places the last point), a right-click, or **✓ Done with this trace**. While drawing, `Backspace` takes back the last stretch.
- `Alt`+click always places a point, even on another trace's end.
- **Where to click:** single slices are more accurate than the max projection, because on a projection a click can't say which of two stacked tracks you mean. Where chromosomes are crowded, click every 2–3 µm and at sharp turns. If a stretch cuts across to a neighbour, press `Backspace` and click a point in between.
- **Trace on:** the channel the path follows is shown under the table while Trace or Guide is picked. It must be the ZYP1 channel.

**Suggestions.** While you trace, SynaptoSnap may suggest the way on as a dashed yellow line from the end of your trace. It appears only where your trace runs along the automatic trace and the way on is clear. It stops before uncertain places: gaps, ambiguous junctions and sharp changes in depth. The line is see-through, so you can judge the suggestion by the image under it. It has the same strength on every slice, so it doesn't fade away where it runs on into other slices.

- Press `1` to take it, or click on it to take it up to that point. To ignore it, just keep clicking.
- `Shift`+scroll over the view makes it longer or shorter before you take it. The faint dotted line beyond shows how the automatic trace carries on.
- The **Suggestions** setting in the tracing panel sets the longest suggestion (3, 5, 8 or 12 µm) or turns them off.
- If you haven't run the automatic trace, one is made in the background (about 10 s); the hint at the bottom of the view says *suggestions: preparing* until then.
- While a trace is in progress, the number keys only take suggestions. Finish the trace before picking another chromosome. The line at the bottom of the XY view always says what the keys do.

**Asynapsis and partner switches (splitting a trace).** A chromosome's trace is a synaptonemal complex: two homologous axes running together, drawn as a ladder (two rails with rungs). Where the axes part, split the trace:

- **Split:** trace up to where the axes part and press `F` (or **⑂ Split into axes**). Clicks now trace one axis as a single thin line. It takes the letter (a or b) of the rail it leaves from, so the ladder keeps its colours. `Tab` switches to the other axis. Unpaired axes follow the channel chosen under **Axes on** (the axis marker, e.g. ASY1). SynaptoSnap remembers it by channel name for the next file. Suggestions are off along axes.
- **Colours:** each chromosome's two homologues are drawn in two shades of its colour: axis a and rail a lighter, axis b and rail b darker. The rungs keep the chromosome's own colour. You can follow each homologue through the ladder and see which rail an axis joins.
  - **Colours follow a homologue through a partner switch.** Where axis 3a goes on as rail b of chromosome 5, that rail of chromosome 5 takes 3a's shade, and chromosome 5's other rail keeps 5a's. The rungs keep chromosome 5's own colour; in the table bar that rail is 3a's shade too.
  - **No two homologues share a colour** when the trace allows it, whichever way you drew the axes and however many chromosomes swap partners. When two chromosomes swap partners both ways (1a goes on along chromosome 2 and 2a along chromosome 1), the result is four homologues: 1a, 1b, 2a, 2b.
  - Where there is a choice, an axis keeps the shade of the rail you traced it from, and a switch passes that shade on to the rail it joins. Otherwise the part traced first keeps its colour.
  - While a chromosome is still in loose pieces, a piece can share a shade, shown in the axis rows as 3a (2).
- **Loops:** a linear chromosome's axis runs from one end to the other, even in a multivalent, so an axis that closes into a loop (no ends) is almost always a wrong join.
  - An edit that closes one asks first: **Keep it** or **Undo**. That covers one axis running back into itself, or both homologues of a bivalent looping together.
  - A kept loop, or one in a file you open, is marked ⚠ on the chromosome's row, as *⚠ loop* on the axis row (▸), and in the warnings above the table.
- **Joining a loose axis that is already traced:** click near its end to select it, then click (or `Shift`+click, for a straight stretch) a junction or ladder end with a rail free, or its partner's loose end. It joins there as if you were still tracing it.
  - Each rail stays on one side all along a synapsed stretch, however many clicks it took and whichever end you extended it from.
  - Adding an axis never recolours the ladder. If both axes of a split head the same way, the second one crosses over to its own rail.
- **Junctions are points you can click, like ends.** A junction is a split, a place where the axes pair up again, or a rejoin point where an axis joined another ladder's end. Each is marked by a bar closing the ladder. The axes leave from its two corners, one from each rail, and ease onto their own course. (With ladders off it is a ring.)
  - If a strand is still missing there, clicking the junction starts tracing it. That covers the other axis of a split (after `Esc`, or after its partner joined another trace), and the other rail of a ladder that an axis joined.
  - Once both rails go on as axes, the junction is complete; go on from an axis's end instead.
- **Pair up again (a bubble):** trace both axes to where they meet, then press `F` (or click the partner axis's end, the white dot). The trace goes on synapsed from there.
  - If the part after the bubble is already traced, take each axis to its end: click that ladder end while tracing the axis, or press `F` once the partner is there. The order doesn't matter.
  - While tracing an axis, a click on any ladder end with a rail free connects the axis there. That covers your own chromosome's ladder and another chromosome's (a partner switch). It wins over the axis's own last point when the ladder end is nearer the click.
  - After one axis connects, the tool goes straight on with its partner from the split, if that isn't traced yet.
- **Partner switch:** while tracing an axis, click near the end of another chromosome's trace. The axis ends there and goes on as one of that trace's rails. Each keeps its own number. This works the other way round too: start a new trace on a loose axis end. If the axis should be the other rail, select it (Select) and press **Swap rails**.
- An axis can only join a trace at one of its ends, not in the middle. It can also join another chromosome's split that still has an axis to trace: it then becomes that axis.
- **Synapse again with a new partner (an inversion loop):** while tracing an axis, press `Shift+F` (or **⤳ Synapse here**) where it pairs with something other than its partner from the split.
  - The trace goes on synapsed from there. The other rail at that point is left open for another axis to join, e.g. the other homologue coming back round the loop.
  - `F` does the same when the partner isn't traced yet, or ended where this axis has no place. `F` again straight away goes back to the axis.
- **Tracing an inversion** (both homologues run round the loop in opposite directions; only the crossing stays unsynapsed):
  1. Trace one arm synapsed up to the crossing, `F`, then trace the axis to where the loop's synapsis starts, and `Shift+F`.
  2. Trace round the loop. At its other end press `F`, and take the first axis to wherever it goes: back to the first arm's split, or on to the other arm.
  3. If its letter's rail is taken where it ends, it becomes the other axis, as long as its partner isn't traced yet. Then trace the partner on, and `Shift+F` where the second arm starts. Trace that arm synapsed.
  4. Finally click each junction that still lacks a strand, and take that axis to the ladder end with that rail free.

  Every junction then has one ladder and both axes, the status is *ok*, and the axis rows (▸) show the two homologues paired with each other.
- **Joining loose ends within one trace:**
  - While tracing a synapsed stretch, a click on a loose axis end of the same trace runs the ladder up to it. That axis joins it as its rail, and the tool goes on with the other rail's axis.
  - While tracing an axis, a click on another loose axis end of the same trace joins them. With the same letter they become one axis; with the other letter the two homologues meet and pair up there.
- **Two pieces of one chromosome** traced separately, each split: join a loose axis of one to a loose axis of the other by clicking its end, then the other end. Which axis is called a and which b was up to each piece, so the piece joined on swaps its letters to match where needed. The message says so.
- An axis can also just stop (`Esc`): the stretch stays unpaired to its end.
- In Select mode, **Synapsed / Axis a / Axis b** change what a selected segment is.
- **Lengths:** the table gives each chromosome's synapsed length and its unpaired axis a and b. The status says *one axis not traced* where a split has only one axis so far. **Axis lengths CSV…** saves the homologues' lengths.
- **Homologues (▸):** ▸ on a row (or on the # heading, for all of them) opens a row for each homologue, followed through splits and joins (3a = chromosome 3, axis a).
  - **Its bar** is the homologue end to end, read from its own chromosome's end: its own shade on top, and where it is synapsed the shade of the homologue it pairs with there underneath. Where it is unpaired it is a thin line. So 1a reading *with 1b, unpaired, with 2b* has switched partners.
  - **Its numbers:** its synapsed and unpaired lengths. ⚠ means it closes into a loop, pairs with itself, or is in pieces (a gap along it isn't joined).
  - **Click it** to highlight that homologue. Click its bar to change the colour of the chromosome it's named after (its two homologues are that colour's two shades).
- **Multivalents are one row.** Chromosomes joined by a partner switch share one row, e.g. **1+2**:
  - **Its cartoon** puts its chromosomes side by side, one lane each, top to bottom in the order the # column lists them. Two chromosomes make four rails, three make six, and so on.
    - Each lane is that chromosome along its length: synapsed stretches as two rails (a over b, each in the shade of the homologue on it), and unpaired axes as thin lines.
    - An axis that switches partners crosses from the rail it leaves to the rail it joins in the other chromosome's lane. The lanes are lined up so those crossings are about as long as their axes, so a reciprocal swap shows as an X between two lanes.
    - Follow a shade to follow a homologue. In the swap of 1 and 2 above, light blue (1a) leaves chromosome 1's first stretch, where it pairs with 1b, and crosses down into chromosome 2's second stretch, where it pairs with 2b. Light green (2a) crosses up the other way.
  - **Its numbers:** *Syn.* is their synapsed length together, and one cell gives their unpaired axes together (hover for each one's).
  - **Its status** treats the multivalent as one trace: ✓ when all its parts are joined and every split has both axes; otherwise it says what's missing, e.g. *2 splits with one axis*.
  - **Its eye** hides or shows all of them, and a click highlights them all (`Delete` then deletes them). The active chromosome stays the one it was if that's one of them, otherwise becomes the lowest.
  - **Its numbers** in the # column are stacked, one beside each lane. Click one to highlight that chromosome and make it the active one (the active one is in the accent colour).
  - **▸** opens its homologues, one row each (above). Inside a multivalent the chromosome numbers say little about what is joined to what, so its chromosomes don't get rows of their own.

**Unassign or delete?**

- **Unassign** (`0`): takes a segment off its chromosome but keeps it in the trace, muted, so you can use it later. Use it for real SC you haven't sorted out yet.
- **Erase / Delete:** removes it from the trace altogether. Use it for junk: background, duplicates, wrong joins (erase the bad stretch and the trace splits there).

**Two chromosomes on one track.** Where two SCs run together as one track, hold `Shift` in Paint, Route or Select to add a segment as a shared stretch, or use Guide or `Alt`+click in Trace to draw the second chromosome along it.

**Seeing what you are doing.**

- On slices, trace parts near the current slice are solid and parts further away fade out (*Solid within ± µm* sets the distance: 1.5 µm, its maximum, by default); only the solid parts can be clicked.
- Click a chromosome's eye in the table to hide it, use **Show only chromosome N** / **Show all**, or **Hide unassigned**. The eye at the top of the table (or `T`) hides or shows all trace lines at once.
- The *Chromosomes* labels layer (each chromosome's voxels in its colour) starts hidden; tick it in the Layers panel to see it. The trace lines show the result either way.
- **Going through a chromosome's segments:** click its row, then `]` goes to its first segment and on to the next, `[` to the previous (starting from its last). The line under the table says which one is shown, its length and depth range. Click the *none* row to do the same with the unassigned pieces, longest first.
- **Unassign all** (with pieces) takes every segment off its chromosome, as pieces to give out again; **Renumber by length** orders chromosomes from longest to shortest, each keeping its colour (Ctrl+Z puts the old numbers back).

### The automatic trace (experimental)

Open **Automatic tracing** (experimental) at the bottom of the Chromosome tracing section. Check everything it gives.

1. Choose the input: the **raw SC (ZYP1) channel**. It defaults to the most line-like channel, which is ZYP1 on the test files, but check it.
2. Set **N**, the number of bivalents (5 unless you change it), and click **Trace chromosomes**.

In sparse nuclei the chromosomes are usually separated automatically. In dense nuclei the N longest confident pieces are numbered and you assemble the rest by hand (above).

**If the result looks wrong:**

- Neighbouring tracks merge: raise *Ridge threshold* or lower *Ridge scale*.
- Tracks break into many pieces: lower *Ridge threshold* slightly, or raise *Ridge scale* a little.
- One track is traced twice, one copy above the other: set a smaller *Axial blur σ for sharpening*, or untick *Sharpen along Z first*.
- Dash-dotted links are the less certain joins across gaps. Check them first: select one and press `B` to turn it off, or untick *Link longer gaps along faint ridges* / *Link gaps where the image stays bright*.
- The results warn that the mask is thick or fills its bounding box: the threshold selected the nucleus rather than the tracks.

### Saving traces

Everything that opens or saves a file is in the **I/O** tab: traces and regions first, then the CSV tables, the image as `.czi`, snapshots and movies. Traces are saved as SNT `.traces` files, which open in Fiji: start SNT on the same `.czi` and use *File › Load Tracings*. Each chromosome's synapsed part is one path, named `Chromosome N`, as before.

- **Split traces:** each unpaired axis is a further path, `Chromosome N axis a` / `axis b`, stored in SNT as a branch of the synapsed path it splits off. In SNT each chromosome is therefore one tree.
- Filter on `axis` in the path names to separate unsynapsed from synapsed lengths.
- If the axes pair up again, the synapsed part after that is `Chromosome N (part 2)`.
- SNT allows only one parent per path, so an axis's far end is stored by position only: exactly on the end of the path it continues into. A partner switch is also written into the name, e.g. `Chromosome 3 axis a -> Chromosome 5 rail b`. Opening the file here joins them up again.
- **An axis end that is a little off** (moved in Fiji, or traced there by hand) still joins when it lies within 0.2 µm of an end it can belong to, or 4 voxels if that is more. That end is either the end of a synapsed path of its own chromosome, or the trace its name continues into. The trace panel lists each one joined this way; saving then writes it exactly on that end. An axis end that is loose but within 1 µm of such an end is listed too, to check: a homologue cannot be measured across a loose end.

**Measuring along homologues (e.g. HEI10 foci).** The traces file stays as above, with one `Chromosome N` path per synapsed SC, so SC lengths mean what they always did. To measure along each homologue through its unpaired stretches as well, use one of these:

- **Save homologues…** (I/O tab) saves a second `.traces` file, `{name}_homologues.traces`. It holds one path per homologue, end to end through its synapsed stretches and its unpaired axis alike, so the line doesn't break where the chromosome splits.
  - Paths are named `Homologue 3a`. After a partner switch the homologue goes on along the other chromosome, and the name says so: `Homologue 3a + 5b`.
  - Each synapsed stretch appears twice, once in each homologue, on the same points.
  - A script that measures along each path, as for SC traces, then measures along homologues: a focus's position on its homologue, and the distance between two foci on it, synapsed or not.
  - It opens in Fiji. It is for measuring only: the trace is still saved to its own file, and opening the homologues file here warns that its paths overlap.
- **Homologue paths…** (Tables) is the same in CSV. It has every point of each homologue in order, with `distance_um` along it, `x_um y_um z_um`, `synapsed` (1 or 0) and `on_chromosome` (whose trace that stretch is on).

- **Save as…** creates a new file. In Chrome and Edge you choose its name and folder; afterwards **Save** keeps writing to that file. Tick *Save as… includes unassigned pieces* to save the pieces without a chromosome too.
- **Save** writes your changes back into the file the trace came from. This works for a `.traces` file you opened in Chrome or Edge, with **Open**, **Open .traces…** (I/O tab), or by dropping it on the window. Save always includes the unassigned pieces, so nothing still in the trace is dropped from the file.
  - The first time, it asks before replacing the original file: SynaptoSnap writes the file in its own way, so anything else SNT kept in it (its own path names, tags, fitted paths) is lost. Use Save as… instead to keep the original as it is.
  - Edge or Chrome may also ask once for permission to change the file.
- **Keys:** `Ctrl+S` saves (as the Save button) and `Ctrl+Shift+S` is Save as…; on a Mac, `Cmd+S` and `Cmd+Shift+S`. Without a trace, `Ctrl+S` saves the regions file if there are regions or notes, and otherwise opens the I/O tab.
- The line above the buttons names the file the trace is saved to and shows **● unsaved changes** when there are edits since the last save. Closing the window with unsaved changes asks first.
- **Safari and Firefox** don't let web pages write to files. There, Save and Save as… ask for a file name, and the file goes to your downloads.
- **CSV:** under **Tables** in the I/O tab, **Lengths…**, **Trace coordinates…** (µm), **Axis lengths…** and **Homologue paths…** also ask where to save, in the same way. In the lengths table, `length_um` is the synapsed length; split traces add `unsynapsed_axis_a_um` and `unsynapsed_axis_b_um`.
- **Labels:** the *Chromosomes* labels layer can be exported as a channel of a new `.czi` (I/O tab).
- **Opening SNT traces:** path names such as `Chr 2`, `Chromosome 2` or `SC2` set the chromosome number; paths without a chromosome name come in unassigned (muted). If no path is named after a chromosome, each SNT path tree becomes its own chromosome: merge them with Paint (pick a number, click a path), or name the paths `Chr 1`, `Chr 2`… in SNT before opening. The file must come from the same image (same crop); a warning says if the sizes differ.
- `.traces` files exported before 2026-11-25 don't open in SNT 5. Open them here and save them again.

## Exporting a new .czi (I/O tab)

Choose which layers become channels, then:

- **Region:** the whole volume or only the clipping box.
- **Values:** the raw data, or with the current display contrast and gamma applied.
- **Pixel type:** 8-bit, 16-bit, 32-bit float, or automatic (use 16-bit for up to 65,535 labelled objects).

The file is an uncompressed CZI with the voxel size, channel names and colours, the original instrument metadata, and the processing history. Exported files have not yet been checked in ZEN or Fiji, so open one there before relying on it.

## Turing-pattern stacks

1. If the signal dims with depth: Process › Depth attenuation correction.
2. Process › Difference of Gaussians with σ1 ≈ spot radius / 2 and σ2 ≈ 2 × spot radius, to isolate the pattern scale.
3. Analyze › Pattern spectrum for the wavelength and whether it is spots or stripes.
4. Analyze › Spot detection (diameter ≈ spot size, min distance ≈ 0.7 × spacing) for spacing statistics and regularity.
5. For segmented spots: Threshold → Fill holes → Size filter → Label (or Watershed) → Measure objects.

## Limits

- One scene and one time point are loaded at a time.
- Every layer is held in memory. A few GB is fine; for bigger files, use the Z range and binning in the load dialog.
- 3D shows up to 6 visible intensity or mask layers plus 1 labels layer.
- Exported files are uncompressed, so they can be larger than zstd originals.

## Updates and versions

- After updating the files, start SynaptoSnap with `SynaptoSnap.bat` so the installed app picks up the new version, or reload with `Ctrl+R`.
- The version is shown next to the title; hover over it for the tracing engine version. The tracing panel warns when a trace was made by an older engine.
- When a new version is published while SynaptoSnap is open (website or installed app), a **Reload for v…** button appears in the header. Online, every start loads the current version.
- SynaptoSnap was called CZI Volume Studio until 26 November 2026.

How the tracer works, how well it does on test and real nuclei, how it was tested, and the source files are described in [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Tests

The integration tests drive the real app as a person does: they open demo volumes, click along chromosomes, join and split traces, and save and reopen files. They check that changes don't break what already works. Run them all before publishing a change:

```powershell
powershell -ExecutionPolicy Bypass -File tools\test.ps1
```

They also run on GitHub for every pull request. [tests/README.md](tests/README.md) says what they cover, how to watch them run, and how to add one.

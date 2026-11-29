# Performance

Baselines and budgets. **Don't claim a performance change without before and after numbers from this method.**

## Baseline

Measured 2026-11-07: production build, Apple M1 Max, 32 GB, Chrome 156, 60 Hz display, Node 26, served from localhost. The app chunk has the same content hash on commit `c17be93` and on the Phase 0 branch, so these numbers describe the MVP.

**Read these with care.** This is a fast, idle machine with no network, so the numbers show relative cost and catch regressions. They don't predict a venue laptop. Frame tests use synthetic input events.

### Bundle

| | Raw | Gzip |
| --- | --- | --- |
| Initial JS (7 files, before the app loads) | 562 KB | **172.8 KB** |
| App chunk, loaded right after (`ssr: false`) | 831 KB | **260.3 KB** |
| JSZip chunk, on demand at package export | 190 KB | 55 KB |
| CSS | 57 KB | 10 KB |
| Fonts (2 Inter subsets) | 45 KB | n/a |
| HTML | 6.4 KB | n/a |

**Since the baseline**, measured 2026-11-07 with `npm run perf:bundle` and the browser's resource timings:

| Change | Initial JS | Loaded with a project | On first Live preview |
| --- | --- | --- | --- |
| Baseline | 172.8 KB | 260.3 KB | n/a |
| Undo and redo | 172.8 KB | 261.4 KB (+1.1) | n/a |
| Motion Lab V1 | 172.8 KB | 264.2 KB (+2.8), now split into chunks of 222.9 and 41.3 KB | +7.0 KB, its own chunk |
| Preview label layout | 172.8 KB | unchanged | 7.5 KB (+0.5) |
| Example gallery | 172.8 KB | largest app chunk 223.7 KB (+0.8, the catalog and list) | builders 1.5 KB, on first use |

Since the app chunk is split, the "largest lazy chunk" line of `perf:bundle` understates what loads with a project: add the two chunks.

### Largest dependencies

Module sizes before bundling, from `next analyze`. They overlap with the table above.

| Package | Raw | Where |
| --- | --- | --- |
| `next` (with React DOM) | 667 KB | Initial |
| `konva` | 192 KB | App chunk |
| `@base-ui/react` | 186 KB | App chunk |
| `react-reconciler` (for `react-konva`) | 129 KB | App chunk |
| `zod` | 106 KB | App chunk |
| App code (`src/`, all layers) | about 113 KB | App chunk |
| `jszip` + `pako` + `lie` | 90 KB | On demand |
| `sonner` | 35 KB | App chunk |
| `cn` | 26 KB | App chunk |

### Initial route

| Metric | Result |
| --- | --- |
| HTML response time | 1.4 ms (18 ms first request) |
| First paint, repeat load | 44 to 212 ms (background only) |
| **First contentful paint, repeat load** | **344 to 428 ms** (6 samples) |
| Load event, repeat load | 35 to 195 ms |
| Cold first load | 484 KB transferred, load event 157 ms. Timing is a single sample and FCP wasn't reliable, so treat cold load as not yet measured |

The server sends an empty shell, so nothing meaningful paints until the 260 KB app chunk has loaded and run. That's the main gap between first paint and FCP.

### Editor frame times

Intervals between animation frames, in ms. 16.7 is a perfect 60 fps. Each cell gives the range of p95 across repeated runs of 180 frames: 4 for zoom, 3 for drag, 2 for pan. p50 was 16.7 in every run.

| Screens | Cabinets | Zoom p95 | Over 20 ms | Drag one, p95 | Pan p95 |
| --- | --- | --- | --- | --- | --- |
| 1 | 8192 | 17.9 to 18.0 | 0 | 17.8 to 18.0 | 18.2 to 18.3 |
| 3 | 72 | 17.9 to 18.2 | 0 | 18.1 to 18.3 | 18.1 to 18.2 |
| 20 | 480 | 17.9 to 18.3 | 0 | 18.2 to 18.4 | 18.2 to 18.3 |
| 100 | 2000 | 17.5 to 18.1 | 0 | 17.5 to 17.8 | 18.1 to 18.3 |
| 500 | 2000 | **33.3** | 15 to 19 of 179 | Invalid: selected nothing | 17.4 to 17.9 |

Dragging all 100 screens at once: p95 18.4 to 18.6, with no frames over 20 ms.

### Rendering

**The editor holds 60 fps through 100 screens on this machine.** Zoom begins to drop frames only at 500 screens, well beyond a typical show.

The first drops follow screen count rather than cabinet count: one screen with 8192 cabinets stays smooth, while 500 screens with 2000 cabinets don't. That fits the code, where each zoom frame re-renders `TopBar` and every `ScreenItem` (no `memo`) and rebuilds their Konva nodes, including screens outside the view. It's inferred from scaling and reading the code, and hasn't been confirmed with a profiler. There's no measured need to change this yet.

### Motion Lab

Live preview frame intervals, in ms: two runs of 180 frames each, Content Flow, guides and overlap marks on. Measured 2026-11-07 on `feat/motion-lab`: same machine, Chrome in a 1280 × 582 viewport at device pixel ratio 1.5.

| Fixture | Screens | Master | Target | p95 | Over 20 ms | Late | Skipped |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `motion` | 3 | 2688 × 768 | 30 fps | 17.2 | 0 | 0 | 0 |
| `large` | 100 | 5120 × 6400 | 30 fps | 17.2 to 17.5 | 0 | 0 | 0 |
| `n500` | 500 | 6400 × 5120 | 30 fps | 17.1 to 17.4 | 0 | 0 | 0 |
| `motion`, `large`, `n500` | | | 60 fps | 17.0 to 17.1 | 0 | 0 | 0 |
| `large` at 100% zoom (off-screen image at its 4096 px cap) | 100 | 5120 × 6400 | 60 fps | 17.3 to 17.4 | 0 | 0 | 0 |

**Label layout.** Laying out labels so they never overlap first ran on every drawn frame. Against the previous build, measured A/B in the same session on `n500` at 30 fps over five runs of 180 frames, it added 3 to 4 frames over 20 ms per run (previous build: 0 to 1), with 4 to 14 late frames. The layout is now cached and recomputed only when the scene, view, size or toggles change. After that change, five runs had 0 frames over 20 ms and p95 of 17.2 to 17.6 ms, with 0 late and 0 skipped. While panning, which recomputes the layout on every frame, three runs of 120 frames had 0 frames over 20 ms and p95 of 17.1 to 17.6 ms, including at 31% zoom with about 70 labels on screen.

Content frames advanced at the target rate in every case: 23.9, 25.0, 30.0, 50.5 and 59.9 frames per second, counted over 2 s. At 2× speed, 50 fps content asks for 100 frames a second from a 60 Hz display, so about 40 a second are reported as skipped, by design.

**Editor, before and after Motion Lab.** p95 in ms, three zoom runs and two drag runs each, same session and viewport. The editor is unchanged within noise.

| Test | `main` at `c361ceb` | `feat/motion-lab` |
| --- | --- | --- |
| Zoom, 3 screens | 17.3 to 17.5 | 17.3 to 17.4, one first run at 32.4 |
| Zoom, 100 screens | 50.1 to 50.9 | 50.1 to 50.4 |
| Drag one, 100 screens | 17.6 to 17.7 | 17.2 to 17.6 |

This environment is slower at zooming than the [baseline](#editor-frame-times): 100-screen zoom gives about 50 ms here against 18 ms there, on both builds. An earlier run of the same `main` build at 1280 × 619 gave 67 to 83 ms. Viewport size and device pixel ratio differ from the baseline, which wasn't recorded with them, so compare only within one table.

### Exports

Time from click to finished file, as the range over repeated runs (3 runs, or 2 at the limit). Longest stall is the longest main-thread task.

| Project | Canvas | PNG | SVG | Resolume package | Longest stall |
| --- | --- | --- | --- | --- | --- |
| 3 screens | 1536 × 768 | 15 to 24 ms | 2 to 5 ms | 108 to 143 ms, 0.3 MB | Under 50 ms |
| 20 screens | 2560 × 3072 (8 MP) | 66 to 70 ms | 2 to 4 ms | 452 to 466 ms, 1.7 MB | Under 50 ms |
| 100 screens | 5120 × 6400 (33 MP) | 190 to 211 ms | 4 to 6 ms | 1.3 s, 8.8 MB | 58 to 79 ms |
| 1 screen at limit | 16384 × 8192 (134 MP) | 552 to 692 ms | 6 to 7 ms | 2.1 to 2.3 s, 2.3 MB | 192 to 323 ms |

### Measurements under system load

An earlier session on the same code gave far worse numbers, and they didn't reproduce on an idle machine:

| Test | Under load | Idle |
| --- | --- | --- |
| Zoom, 100 screens, p95 | 67 to 133 ms | 18 ms |
| Zoom, 500 screens, p50 / p95 | 117 / 251 ms | 16.7 / 33 ms |
| PNG, 33 MP | 937 ms | 200 ms |
| Package, 100 screens | 6.0 s | 1.3 s |
| Package, limit size | 10.8 s | 2.2 s |

The cause wasn't identified. That session followed a fresh install of about 600 MB, and iCloud Drive was later seen using a full CPU core on this machine, so [background syncing](TESTING.md#environment) is a possibility, but this is unconfirmed. These aren't a baseline. They are a warning: a busy or slower machine could plausibly see costs this high, and **nothing has been measured on venue-class hardware**.

### Pure engines

Median ms, from `npm run perf:engines`.

| Project | `resolveMapping` | `validateProject` | Scene + SVG |
| --- | --- | --- | --- |
| 100 screens | 0.04 | 0.22 | 0.42 |
| 500 screens | 0.21 | 3.81 | 1.25 |

Validation is O(n²) in screens, and runs on every edit. At 500 screens it's still well under a frame.

### Memory

| Item | Finding | Basis |
| --- | --- | --- |
| JS heap, typical | 29 to 87 MB during the runs above | Measured (`performance.memory`, coarse) |
| Canvas during PNG export | Width × height × 4: 131 MB at 33 MP, **537 MB at the limit** | Calculated. Not in the JS heap |
| Package export | Holds every finished PNG in memory until zipped. Canvases aren't released explicitly | From the code |

Total process and GPU memory were **not measured**. On a smaller laptop, the limit-size export is the most likely thing to fail. It did not fail on this machine.

## Budgets

| Metric | Budget | Baseline | Status |
| --- | --- | --- | --- |
| Initial JS, gzip | ≤ 190 KB | 172.8 KB | ✅ |
| App chunk, gzip | ≤ 280 KB | 260.3 KB | ✅ |
| Initial + app chunk, gzip | ≤ 460 KB | 433.1 KB | ✅ |
| FCP, repeat load | ≤ 500 ms | 344 to 428 ms | ✅ |
| Zoom, 100 screens, p95 | ≤ 20 ms | 18.1 ms | ✅ |
| Zoom, 500 screens, p95 | ≤ 34 ms | 33.3 ms | ✅ (at the limit) |
| Drag all, 100 screens, p95 | ≤ 20 ms | 18.6 ms | ✅ |
| PNG, 33 MP | ≤ 500 ms | 211 ms | ✅ |
| PNG, limit size | ≤ 1.5 s | 692 ms | ✅ |
| Package, 100 screens | ≤ 3 s | 1.3 s | ✅ |
| Longest main-thread stall during export | ≤ 500 ms | 323 ms | ✅ |
| `validateProject`, 500 screens | ≤ 16 ms | 3.8 ms | ✅ |
| Motion Lab preview, 500 screens, p95 | ≤ 20 ms | 17.4 ms | ✅ |
| Motion Lab chunk, gzip | ≤ 15 KB | 7.5 KB | ✅ |

These budgets apply to this reference machine, idle, and exist to catch regressions. Size budgets sit just above the baseline to stop growth, so new dependencies must fit inside them or justify raising them. Venue-laptop budgets can only be set after measuring one.

## Priorities

Effects are expectations until measured. Don't optimize without a failing measurement.

1. **Measure on venue-class hardware.** The biggest unknown, and it decides whether anything below is urgent.
2. **Code splitting:** the only measured user-facing gap. Separate the start screen from the workspace, so Konva doesn't load until a project opens.
3. **Lazy loading:** keep JSZip lazy, and review `zod` and `next-themes`.
4. **Avoid unnecessary rerenders:** isolate `TopBar` from viewport changes and `memo` screen items, when a measurement calls for it.
5. **Efficient canvas rendering:** skip screens outside the view, or use a layer transform for zoom and pan, when a measurement calls for it.
6. **Export memory:** release canvases after each image, and test the limit size on a smaller machine.

## How to measure

Use a throwaway clone so that fixtures and builds stay out of the working copy.

```bash
git clone <repo> /tmp/ppl-perf && cd /tmp/ppl-perf && npm ci
PERF_OUT=public/perf npm run perf:engines       # timings in public/perf/engines.txt, plus fixtures
cp scripts/perf/browser-harness.js public/perf/
npm run build
npm run perf:bundle                             # sizes. Add -- --check to enforce budgets
npx next analyze --output --snapshot base       # per-package composition
npx next start -p 3212
```

In Chrome, on `http://localhost:3212`, in the DevTools console:

```js
await import("/perf/browser-harness.js");
ppl.loadMetrics();                  // after a reload, for repeat-load numbers
await ppl.importFixture("large");   // small, medium, large, n500, limit
await ppl.measureZoom();
await ppl.measureDrag();            // moves content: re-import before exports
await ppl.importFixture("large");
await ppl.measureExports();         // captures files in memory, no downloads
```

**Rules, learned the hard way**
- Confirm the machine is idle first. `await ppl.frames(90)` should give a p95 near 17 ms, and no install, build or indexing should be running.
- Repeat every test and report the range. A single run can be wrong by a factor of five.
- If a result surprises you, check that the test really did the work. `measureDrag` reports what it selected: an empty `selection` makes the run invalid.
- Keep the tab visible. Clear the origin's site data afterward.
- Record the commit, machine and any differences in method alongside new numbers.

## Content Engineering

### Aurora Gradient (Motion Lab pattern)

Measured 2026-11-08: production build, Apple M1 Max, 32 GB, Chrome, Node 26, `npx next start -p 3102`. Before is `main` at `c21af29`, built in the same worktree.

| | Before | After |
| --- | --- | --- |
| Initial JS | 172.8 KB | 172.8 KB (unchanged) |
| Largest app chunk | 223.7 KB | 224.2 KB (+0.5: pattern list, settings store, header button) |
| Second app chunk | 10.8 KB | 11.8 KB (+1.0: the Aurora engine, reached through `renderPattern`) |
| Live preview chunk | 7.5 KB | 7.6 KB (+0.1) |

**Preview, Festival Main Stage** (5120 × 1664 master, 6 screens, 13% zoom, a single run per setting, not the full harness): the browser preview read 59.9 to 60.0 fps with 0 late and 0 skipped frames at flow speeds 1× and 4×. Each frame draws one linear gradient and up to 16 additive radial glows on the off-screen master. This is browser preview FPS only; it says nothing about LED refresh. Venue laptops are unmeasured.

### Wall Build (Live preview source, C6)

Measured 2026-11-23: production build, Apple M1 Max, Node 26, gzip sizes from `npm run perf:bundle`. Before is `a6c5098`, with the module written but not registered; after adds the four registration edits.

| | Before | After |
| --- | --- | --- |
| Initial JS | 172.8 KB | 172.8 KB. One 1.8 KB initial chunk has a new hash and the same size |
| All lazy chunks together | 434.1 KB | 444.2 KB (+10.1) |
| Engine and painting, its own chunk, loaded when the source is first selected | n/a | 6.8 KB |
| Controls, their own chunk, loaded when the source is first selected | n/a | 2.2 KB |
| New dependencies | n/a | none |

The remaining 1.1 KB is the catalog line, the source, its store and settings, and the bundler splitting chunks differently.

**Preview frame intervals.** Headless Chrome 158, `next start -p 3102`, 1600 × 900 at 2× pixel ratio, fitted to view, 30 fps content. Three runs of 180 frames for each build order, with Content Flow as reference in the same session:

| Project | Content Flow p95 | Wall Build p95, three orders | Over 20 ms | Late, skipped |
| --- | --- | --- | --- | --- |
| Festival Main Stage, 6 screens | 16.7 to 16.8 ms | 16.7 to 16.8 ms | 0 | 0, 0 |
| Stress test, 500 screens | 16.7 to 16.8 ms | 16.7 to 16.8 ms | 0 | 0, 0 |

Headless frame intervals show that the main thread kept up. They don't prove that a visible display did.

**Draw time per frame.** In-app Chromium 156, development transform, a plain canvas, 90 frames across the build, each followed by a one-pixel readback to force the drawing to finish. The readback makes these upper bounds:

| Project, canvas | Operations, median | Draw, median / p95 |
| --- | --- | --- |
| Festival Main Stage, 5120 × 1664 (scale 1) | 0.6 ms | 13.9 / 15.7 ms |
| Festival Main Stage, 2048 × 666 | 0.5 ms | 8.2 / 8.7 ms |
| Corporate Keynote, 4224 × 1536 (scale 1) | 0.2 ms | 7.7 / 8.9 ms |
| 500 screens, 4096 × 3277 | 4.1 ms | 39.3 / 55.2 ms |
| 500 screens, 2048 × 1639 | 4.2 ms | 24.9 / 37.7 ms |

Planning a whole project took 0.1 to 3.6 ms, once per mapping or schedule change. Drawing the workers' rim from their ink outline alone took Festival Main Stage at scale 1 from 17.7 to 13.9 ms median, same method, same session.

**Determinism.** On one canvas backend, the same frame gave the same pixels, whatever was drawn before. Chromium moves a canvas from GPU to CPU drawing after repeated readbacks, and the two smooth the workers' curved edges differently. Cabinet fills and edges are whole-pixel rectangles: the finished wall matched the mapping in all 21,348 samples, read from a real canvas at scale 1 (Center Wall and Header, which share pixels, are covered by unit tests instead).

**Not measured:** a visible display, venue laptops or integrated GPUs, and drawing inside an MP4 export or output window, which Wall Build isn't part of.

## Depth Studio

### Emerald Chamber (first milestone)

Measured 2026-11-12: Apple M1 Max, 32 GB, Chrome, Node 26. Bundle from a production build with `npm run perf:bundle`; before is `main` at `c81a17b`.

| | Before | After |
| --- | --- | --- |
| Initial JS | 172.8 KB | 172.8 KB (unchanged) |
| Depth Studio viewport, renderer and engine | n/a | 11.9 KB gzip, its own chunk, on first open |
| Depth Studio controls | n/a | 3.9 KB gzip, its own chunk, on first open |
| New dependencies | n/a | none |

**Preview, Corporate Keynote** (1,500 particles, default preset, a single reading per setting, not the full harness): the browser preview read 60.0 fps on the production build for the master canvas (4224 × 1536 target, rendered at 1032 × 375), and 60.0 fps on the development server for Main Wall (2688 × 1536 target, rendered at 1032 × 590). Treat both as smoke checks. It is browser preview FPS only and says nothing about LED refresh. Not yet measured: p95 frame time, other densities, full-resolution rendering, and any venue laptop or integrated GPU.

Each frame is one draw of the room (under 200 triangles, shaded per pixel) and one instanced draw of the particles. The preview renders at the size it is shown, capped at twice the CSS size and never above the target's own resolution.

### Content templates (C1)

Measured 2026-11-25 with `npm run perf:bundle`. Initial JS went from 172.8 to 172.9 KB gzip, for the menu line. The builders and the download are a 1.8 KB chunk, loaded when the item is used; JSZip loads as before. Not timed: building the ZIP. Festival Main Stage's 10 templates, PNG and SVG, downloaded within 6 s in headless Chrome.
### Saved settings (Depth Studio and Aurora)

Measured 2026-11-25: production build, Apple M1 Max, headless Chrome 158 at 1280 × 800. Every slider movement is now a project edit (validation, mapping and autosave). Dragging Depth Studio's virtual depth with one input per animation frame, three runs of 120 frames: Festival Main Stage and the 500-screen stress project both had a frame interval p95 of 16.7 to 16.8 ms, with no frame over 20 ms. There's no before figure from the same method. Initial JS stays at 172.8 KB.

## Product Design

### Screen identification and calibration (Preview dialog)

Measured 2026-11-12: production build, gzip sizes from `npm run perf:bundle`. Before is `main` at `c81a17b`, from the build in `app/`.

| | Before | After |
| --- | --- | --- |
| Initial JS | 172.8 KB | 172.8 KB (unchanged) |
| All lazy chunks together | 336.0 KB | 346.9 KB (+10.9) |
| Calibration chunk, loaded when the Preview dialog first opens | n/a | 9.3 KB |

The largest app chunk went from 228.5 KB to 212.8 KB because the bundler moved shared code into a new 17.2 KB chunk; those two together are 230.0 KB (+1.5). No dependency was added. JetBrains Mono is self-hosted by `next/font` and not preloaded.

**Not measured:** preview frame times. Playback repaints only the counter layer, without React state, but there is no before and after figure, so no performance claim is made. The 500-screen example was not opened in the dialog.

## Output Engineering

### Output page (`output.html`, PHYSICAL_OUTPUT O4)

Measured 2026-11-19 on the static export (`npm --prefix desktop run build:web`), JS chunks referenced by each page's HTML. These are first-load sizes; the editor loads more later through `AppLoader`.

| Page | Chunks | Raw | Gzip |
| --- | --- | --- | --- |
| `output.html` | 9 | 740 KiB | 230 KiB |
| `index.html` (editor, for reference) | 7 | 561 KiB | 172 KiB |

The output page imports nothing from the editor: no `state/store`, no module registry, no studio panels or workspace components (`tests/output-runtime.test.ts` walks its import graph). Its size is the three output sources (test card, pixel grid, Depth Studio's WebGL renderer), the project schema and the mapping engines.

**Draw time, one output, in-app Chromium with the pane hidden** (a background page, so treat it as a rough figure): Festival Main Stage, Processor A (3072 × 1920 from a 5120 × 1664 master), median of 10 frames: calibration test card 22 ms, pixel grid 16 ms. Preparing a session (parse, mapping, source) took 0–10 ms. Not a frame-rate claim: O8 measures frame time, memory and the GPU path in the Electron output window on a visible display.

### Every screen as one MP4 each (Wall Build export)

Measured 2026-11-25 in the in-app Chromium of the Claude desktop app, pane visible, dev server (`next dev`), Apple Silicon. Draw plus encode, one screen after another, settings frozen at the start:

| Project | Files | Frames each | Total frames | Time | Per frame | ZIP |
| --- | --- | --- | --- | --- | --- | --- |
| HP Stage (8 screens, 1920 × 1080 master) | 8 | 690 (20 s build + 3 s hold, 30 fps) | 5,520 | 34.5 s | 6.3 ms | 6.5 MB |
| Festival Main Stage (5 of 6 screens, 5120 × 1664 master) | 5 | 150 (5 s, 30 fps) | 750 | 9.4 s | 12.5 ms | 4.5 MB |

JS heap (`performance.memory`) peaked at 78 MB against 62 MB before the export (HP Stage) and 76 MB (Festival). The encoded files live in Chromium's blob storage, not the JS heap, so that figure doesn't include them, and the renderer's own memory wasn't measured. Every screen draws the whole master frame, so the time grows with the number of screens times the master's draw time.
## Fast map (Product Design, 2026-11-25)

`npm run perf:bundle`, production build, same machine as the baseline.

| | Before (main `b433074`, and PR #70) | After (Fast map interface) |
| --- | --- | --- |
| Initial JS | 172.8 KB gzip | 172.9 KB gzip (+0.1: `open-store.ts` and the start screen button) |
| Largest lazy chunk | 163.2 KB gzip | 161.9 KB gzip (chunks are split differently; the app code didn't shrink) |
| Fast map chunk, on first use | n/a | 12.3 KB gzip (36.9 KB raw), engine included |

Parsing and arranging the 8-screen HP Stage list, and 60-screen seeded lists, run on every keystroke with no visible delay on this machine. That is not measured with timings yet.

## Guided LED flow (Product Design, 2026-11-26)

Adds `pdfjs-dist` 6.5.438, loaded only when a PDF drawing is opened (`pdf-reader.ts` is imported dynamically from the guided flow, which itself loads on first use). Its worker runs on the main thread from a lazily imported module, so no worker URL or Electron change is needed. Measured sizes are in DECISIONS (2026-11-26).

## Slice detector (Mapping, 2026-11-28)

`npx vitest run --config scripts/perf/vitest.config.mts scripts/perf/slice-detect.perf.ts`, Apple M1 Max, Node: a 3840×2160 map of 24 screens with 1 px seams, **median 382 ms of 7 runs**. It runs once per imported file, on the main thread; the dialog shows "Reading pixel map…" meanwhile. Not measured on a phone. The detector and its dialog are imported only when a file is picked; the explorer row and its icon are in the initial bundle. Bundle size before and after not measured.

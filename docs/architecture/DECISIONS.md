# Architecture / Product Decisions

---
DATE: 2026-11-07
DECISION: No native Resolume preset generation yet. The package has a manual workflow, and the adapter has an explicit `nativePresetSupport: unsupported` slot.
WHY: The format isn't publicly documented, and no Resolume install was available to test a generated file. A corrupt preset found at load-in costs far more than typing slices.
IMPACT: Users enter slices by hand from the guide. See RESOLUME.md for what would change this.

---
DATE: 2026-11-07
DECISION: Physical lengths are stored as integer micrometres, and pixels as integers.
WHY: Exact arithmetic with no float drift, and no rounding that can hide an error.
IMPACT: Files store `widthUm: 500000`. The UI and manifest show millimetres, as strings formatted with integer maths.

---
DATE: 2026-11-07
DECISION: A region's size is not stored. It is always the screen's resolution.
WHY: Pixel-accurate 1:1 mapping is the product's core promise, and a stored size could drift out of sync.
IMPACT: Scaled regions aren't possible. Mixed-pitch scaling would need an explicit, separate feature.

---
DATE: 2026-11-07
DECISION: Mapping exports are blocked while validation has errors. The report and project file stay available.
WHY: Bad coordinates must not leave the app, but a report that lists the errors and a backup are still useful.
IMPACT: Warnings and notes never block.

---
DATE: 2026-11-07
DECISION: Storage is IndexedDB, with optimistic revision checks and debounced autosave.
WHY: Atomic transactions, larger capacity than localStorage, and the same conflict model cloud sync will need.
IMPACT: Data is per browser and per address. Project file export is the backup and transfer path.

---
DATE: 2026-11-07
DECISION: Importing a project file always creates a new project.
WHY: Opening a file should never overwrite existing work.
IMPACT: Importing the same file twice makes two projects.

---
DATE: 2026-11-07
DECISION: Library cabinets ship as generic profiles only, with no manufacturer names.
WHY: Inventing real product specs would be dangerous. Users enter values from the supplier's data sheet as custom profiles.
IMPACT: Generic profiles are read-only, and can be duplicated as custom.

---
DATE: 2026-11-07
DECISION: Moved `shadcn` to dev dependencies.
WHY: It's a CLI with a large dependency tree (including `ts-morph`), used at runtime only for a CSS import resolved at build time. Production audit findings went from 6 to 0.
IMPACT: Building needs dev dependencies installed, which `npm ci` and common hosts do by default. `npm audit` without `--omit=dev` still reports findings in tooling.

---
DATE: 2026-11-07
DECISION: Content FPS, browser preview FPS and physical LED refresh rate are separate metrics with separate names.
WHY: They measure different things. Showing browser FPS as refresh rate would mislead a technician about real hardware.
IMPACT: Design in [OVERVIEW](OVERVIEW.md#motion-lab). Refresh rate only appears as a data sheet value.

---
DATE: 2026-11-07
DECISION: Motion Lab will start on Canvas 2D, with frame number as the only input to content. No Three.js without a measured need.
WHY: Patterns are 2D and need determinism. Canvas 2D already handles the master canvas size limit. Three.js would add weight for capabilities this doesn't use.
IMPACT: See the escalation order in [OVERVIEW](OVERVIEW.md#rendering-technology).

---
DATE: 2026-11-07
DECISION: SESSION.md is tracked in Git at the repository root.
WHY: The state of the project should travel with the code and be visible to every collaborator and session.
IMPACT: It holds current state only, so it's replaced rather than appended to.

---
DATE: 2026-11-07
DECISION: Performance budgets are checked by hand with `npm run perf:bundle -- --check`, and aren't in CI.
WHY: CI stays simple and non-flaky. The bundle check is deterministic and could join CI later; browser timings can't reliably run there.
IMPACT: PRs touching performance must state their measurements.

---
DATE: 2026-11-07
DECISION: Undo and redo keep immutable project snapshots (`state/history.ts`), recorded by the store's single `edit()` entry point. History lives in memory only, up to 200 steps, and resets when another project opens.
WHY: Every edit is already a pure function returning a new `Project` that shares unchanged parts, so snapshots are cheap and exact, and cover every current and future edit without per-operation inverse code. No dependency was needed.
IMPACT: An undo restores content but keeps the current save revision, so autosave never conflicts. Cabinets saved to the shared library aren't project edits and aren't undone. Stored history across reloads would need a schema change and isn't planned.

---
DATE: 2026-11-07
DECISION: Motion Lab V1 starts before Phase 1 is finished.
WHY: Product priority set by the owner. Phase 1's remaining work (venue performance, offline, rotation, library) doesn't block a preview built on the existing mapping.
IMPACT: The Phase 2 dependency on Phase 1 is waived for V1 only. Venue-laptop measurement remains open for both.

---
DATE: 2026-11-07
DECISION: The Motion Lab preview never blocks on validation. It reads overlap issues from `validateProject` and marks them, and export gating stays as it is.
WHY: A technician needs to see a broken mapping to fix it. A second set of overlap rules would drift from the one that decides exports.
IMPACT: Shared, conflicting and stage overlaps are marked in different colors. See [OVERVIEW](OVERVIEW.md#preview-and-export-validation).

---
DATE: 2026-11-07
DECISION: The preview draws each content frame once onto an off-screen master image and copies each screen's `masterRect` into the rectangle its view already uses. It loads on first use, in its own 7 KB gzip chunk.
WHY: One image per frame keeps shared regions identical and content continuous by construction, with no second mapping engine. Lazy loading keeps the editor's load unchanged.
IMPACT: The off-screen image is capped at 4096 px a side, so a very large master is upscaled in the preview when zoomed in. Exports are unaffected.

---
DATE: 2026-11-12
DECISION: Depth Studio starts before the Sprint 2 items (full-screen output, content templates, module registry). It is built as an isolated, lazy-loaded module: pure maths in `src/engines/depth/`, the renderer and interface in `src/modules/depth-studio/`. Its only shell change is a third canvas mode, `depth`, next to Mapping and Live preview.
WHY: Product priority set by the owner, with an implementation pack the owner supplied. The pack is not in the repository yet: it sits untracked in the `app/` worktree, under `docs/features/depth-studio/`. None of the Sprint 2 items had started, so there was nothing to collide with, and the module touches no mapping, persistence or export code.
IMPACT: Sprint 2 keeps its order and its files. Depth Studio reads canvas and screen sizes from `resolveMapping` and stores none. Its settings are module state and aren't saved until the `modules[id]` project section exists (L2). Full-screen output of a depth scene waits for O2, and frame export for the export milestone.

---
DATE: 2026-11-12
DECISION: The first Depth Studio scene renders with WebGL2 directly, without Three.js. The renderer sits behind three calls: `setScene`, `resize` and `renderFrame`.
WHY: The pack names Three.js, but the scene is a box, a few ribs and one instanced draw, all shaded analytically, which needs no scene graph. Adding the dependency was also not approved in this session: the install was blocked. Measured cost of the module as built: 11.9 KB gzip for the viewport, renderer and engine, and 3.9 KB for the controls, both loaded on first use, with initial JavaScript unchanged at 172.8 KB. Three.js itself was not measured, because it was never installed.
IMPACT: No new dependency. If a later scene needs imported 3D assets (the pack's Floating Product Chamber), Three.js can replace the renderer behind the same three calls, with a measured bundle cost recorded here first. The config, camera, particle and loop maths don't depend on the renderer.

---
DATE: 2026-11-12
DECISION: A depth scene is projected off-axis, through the four edges of the LED plane, from one eye position. Every animated term completes a whole number of turns per loop, and a frame is a function of the config and the frame number alone.
WHY: The off-axis frustum is what makes the wall a window: the plane's edges land exactly on the image's edges at any aspect ratio and any viewer offset, so nothing is stretched. Whole turns close the loop exactly at any speed, and frame-number input makes the preview, a scrub and a future export draw the same pixels.
IMPACT: This is frontal, single-plane perspective, correct for one viewing position. It is not anamorphic calibration across several planes, and the interface says so. Physical wall size is used when the target is a single screen; a canvas or the master uses a nominal 3 m height at the right aspect ratio.

---
DATE: 2026-11-12
DECISION: Sprint 3 contracts. Studios switch from a light catalog (`modules/catalog.ts`) and load modules from a static registry (`modules/registry.ts`) only on first use; each lane declares its module in its own `module.ts`. Saved module data lives in `project.modules[id]` as `{ version, data }` at `SCHEMA_VERSION` 2, with each module parsing its own data. Reports read an `EngineeringSummary` injected into `ExportInput`. Depth Studio moves from a canvas tab into the Content Studio, and plays in Live preview as a `FrameSource`.
WHY: Four lanes start in parallel on the owner's Sprint 3 brief. One registry line per module, written once by the Lead Architect, means no lane edits a shared file to plug in. The schema checks only the envelope, so modules add saved data without a schema bump each time. The report needs engineering values without depending on how LED Engineering computes them.
IMPACT: Initial JavaScript unchanged at 172.8 KB gzip. Schema 1 files upgrade on read with an empty `modules`; `tests/fixtures/festival-main-stage.schema-1.pixellab.json` keeps a schema 1 file for that test. Motion Lab patterns still draw through their own path; only module sources go through `FrameSource`. The studio switch is minimal; Product Design owns its final form.

---
DATE: 2026-11-13
DECISION: Product direction approved by the owner. Pixel Lab becomes desktop-first and web-compatible: macOS Apple Silicon and Windows x64, through Electron and electron-builder, in a future isolated proof of concept under `desktop/`. FFmpeg needs legal review before it is distributed; the proof of concept uses a system-installed FFmpeg. Ultrawide policy: a native-resolution ProRes or PNG master, plus exports per output or per screen, never silently downscaled. The raw WebGL2 renderer stays; no Three.js without a measured need. The browser H.264 exporter stays supported.
WHY: Professional LED content needs native resolutions above the browser encoder's 4096 px limit and formats the browser can't write (ProRes, alpha), plus multi-display output. The current app is client-only and statically exportable, so a desktop shell can host it without a rewrite.
IMPACT: No Electron code yet. The rendering engine and `FrameSource` stay independent of any shell; desktop services will sit behind a platform layer. The architecture review is summarized in SESSION.md.

---
DATE: 2026-11-13
DECISION: The browser MP4 export runs from the Output Studio for the master canvas, each output or each screen. Each target's size and regions come from `resolveMapping` (`engines/video-targets.ts`); an output or screen is cut from the master frame at 1:1 (`modules/output/target-source.ts`). A target H.264 can't take at its own size (over 4096 px a side, over 8,847,360 pixels, or odd) is listed with the reason and never scaled. Sources are frozen when the export starts (`createCalibrationSource`, `createDepthSource`), and an export that shows the logo refuses to start if the logo didn't load.
WHY: Corporate Keynote's master and output are 4224 × 1536, wider than the encoder accepts; the approved ultrawide policy is per-output and per-screen files, not scaling. Cutting from the master frame makes the file show exactly the pixels the Live preview shows. Freezing the source means changing a control mid-export can't change the frames.
IMPACT: Uses Output Engineering's `exportMp4` unchanged, without its optional logo overlay, so the logo is drawn once, by the content. Verified on Corporate Keynote's Main Wall: frame 0 of the file matches the Preview dialog's independently drawn PNG at 53.1 dB PSNR, against 29.7 dB one pixel off. Native-size masters wait for the desktop ProRes/PNG pipeline.

---
DATE: 2026-11-18
DECISION: Alpha 0.1, approved by the owner. The next milestone is an Electron desktop app that completes Mapping → Test card → Output → external monitor → Resolume Arena offline, validated in a field test. Work runs in gated phases: A protection and integration (Lead Architect), B Electron build and run on macOS (Desktop Engineering), C physical output (Output Engineering with Desktop). Builds are unsigned for Alpha. Fonts become local files (`next/font/local`) so builds and runs need no network. ProRes and PNG sequence export (`feature/output-engineering`) stay out of Alpha, backed up on GitHub. Windows support isn't claimed until tested on a real Windows 11 machine. Sprint 3 and the other lanes are paused.
WHY: The product needs one reliable flow used in a real show before more features. Electron was never launched, and full-screen output doesn't exist, so those are the risks to retire first.
IMPACT: Physical output uses independent Electron windows, one per output, placed on a chosen display, at the output's native pixel size with 1:1 device pixels (Retina and Windows scaling accounted for). The design must allow several monitors and several outputs at once, and outputs per screen or per group of screens, even where Alpha implements one. The Live preview keeps its 4096 px cap; output rendering must not inherit it. Desktop and Output agree the output contract before implementing it.

---
DATE: 2026-11-25
DECISION: The Resolume package ships a generated Arena Advanced Output preset, marked as a test (`<project>_arena-preset_TEST.xml`, `src/exports/resolume/arena-preset.ts`), next to the manual slice tables, which stay. `nativePresetSupport` stays `unsupported`. Approved by the owner ("Sí, constrúyelo"), branch only.
WHY: The owner loaded a generated preset in Arena 7.28.1 on macOS: one Screen, eight slices (HP Stage). Arena accepted it and saved it back with all eight slices unchanged; only the internal name and XML whitespace differed. The writer now emits Arena's own form, so apart from the ids it reproduces that saved file byte for byte. RESOLUME.md's conditions for native support aren't all met (several setups, several Screens, Windows), so the file is labelled a test and the README says how to try it safely.
IMPACT: Every Screen's device is virtual and no display id is written, so loading the preset never opens a monitor. Several outputs give one `<Screen>` each, flagged as not verified. Pixel Lab never writes into Resolume's folders: the operator copies the file. The owner's Arena files aren't in the repo; `tests/fixtures/arena-7.28.1-advanced-output-shape.xml` keeps Arena's structure with synthetic names and values. Other package files are unchanged byte for byte; the README gains a section.

---
DATE: 2026-11-26
DECISION: The guided LED flow reads vector PDF drawings with `pdfjs-dist` 6.5.438, loaded only when a PDF is opened. Its worker module is imported lazily and run on the main thread (`globalThis.pdfjsWorker`), not as a Web Worker. No OCR library: an image drawing is shown, and the operator draws the screens and types the sizes. The drawing and the render are kept per project in this machine's IndexedDB (`playground-pixel-lab-guided-media`), never in the project file; the screens and answers are saved in `modules["guided-led"]`, version 1, at the same `SCHEMA_VERSION`.
WHY: The owner's acceptance test starts from a constructivo, and dimension labels and screen outlines in a vector PDF are text and rectangles that pdf.js extracts exactly, offline. Running the worker code on the main thread needs no worker URL, so it works from the static export and inside Electron without touching either's security settings; a one-page drawing is small enough. Media storage isn't decided, so the drawing stays local and the interface says so.
IMPACT: Owner's OK needed before merging, for the dependency. Measured with `npm run perf:bundle` on the production build: initial JS 172.8 KB gzip (unchanged); guided flow chunk 18.4 KB gzip (54.7 KB raw), on first use; pdf.js 148.4 KB gzip and its worker 372.7 KB gzip (legacy build, see below), both only when a PDF is opened. The app imports pdf.js's **legacy** build: the modern build needs `Uint8Array.prototype.toHex`, `Map.prototype.getOrInsertComputed` and `Math.sumPrecise`, which Node 24 (the CI) and older Safari lack, and pdf.js asks for the legacy build in Node. Every modern build from 5.4 on uses them, so pinning an older version doesn't help. Electron 43 (Chromium 150, V8 15.0) has all three, checked in Electron's Node mode. The legacy build costs 32 KB gzip more than the modern one. The worker chunk is over the 280 KB "largest lazy chunk" budget in PERFORMANCE, so `perf:bundle --check` now fails on that line (CI doesn't run it); the alternative would be the legacy build or a self-built subset, not measured. `pdfjs-dist` lists `@napi-rs/canvas` as an optional dependency (native, Node only, never bundled); npm installs it on development machines.

---
DATE: 2026-11-26
DECISION: Schema 3, approved by the owner on 2026-11-26 ("Formato v3 (partir+giro)"). One format change, three optional fields. `OutputSlice.parts` splits a screen across outputs on whole cabinets. `ContentRegion.rotation` turns the content region about its centre, in degrees clockwise on screen; overlap is checked by the real polygon. `ContentRegion.flip` mirrors what the screen reads. Outputs stay straight 1:1 rectangles. `resolveMapping` gives every screen `parts[]`, with `outputRect` as the first part, so code that reads one rectangle keeps working on unsplit screens. The pdf.js dependency in the previous entry was approved by the owner the same day ("Librería de PDF"); merging still needs its own OK.
WHY: A 28-cabinet P2.6 centre screen is 5376 px wide, more than one 3840 px processor input. Splitting it on cabinet columns is how the wall is cabled. Arena's preset format for a turned input and mirror is now known from a file Arena saved, so rotation and mirror go into the same change, not a second one.
IMPACT: Schema 2 files load with only `schemaVersion` changed and map identically (tested with a kept schema 2 fixture). Unsplit, unrotated exports are byte-identical: the export hash tests are unchanged, and rotation and mirror columns appear in `slices.csv` only when a project uses them. The browser video export and the Live output copy straight regions: video targets holding a rotated or mirrored screen say so and refuse; Live output (Output lane, `modules/output/output-session.ts`) doesn't check yet. Split parts work in both, since their regions come from `videoTargets`.
---
DATE: 2026-11-28
DECISION: Proposal, not approved. Pixel Pocket for iPhone packages the same static export with Capacitor 8.6.3 (`@capacitor/core`, `@capacitor/ios`, `@capacitor/cli` as a dev tool), in `ios/`, built with `npm run build:ios`. Two app-local Swift plugins, no plugin packages: `PocketShare` (share sheet for files the app saves) and `ExternalDisplay` (a PNG at 1:1 on an HDMI or AirPlay screen). Details and test status in [IOS](../integrations/IOS.md).
WHY: Electron doesn't run on iOS, and the engine is plain TypeScript. Capacitor reuses Desktop's existing `PIXEL_LAB_STATIC` export unchanged and needs no change in `src/` or `next.config.ts`.
IMPACT: Owner's OK needed before merging, for the dependencies. Web bundle cost: 0, since the web app imports nothing from Capacitor. Native app size not measured: this Mac has no Xcode yet, so the iOS project hasn't been compiled or run on the simulator.

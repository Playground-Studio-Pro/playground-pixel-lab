# Testing

## Run before every PR

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

[CI](../../.github/workflows/ci.yml) runs the same four checks on a clean checkout, on every pull request and on pushes to `main`.

**Passing locally isn't proof of a clean checkout.** Generated files can hide problems, as with the route types that made `tsc` pass only after a build. When changing tooling, test from a fresh `git clone` with `npm ci`.

## Environment

**Don't develop inside a synced folder.** iCloud Drive syncs `~/Documents` on this development machine, and it creates duplicates such as `.next/types/routes.d 2.ts`. These break `tsc` with `Duplicate identifier` errors, and 360 had appeared in `node_modules` when this was found. Heavy syncing also competes for CPU during builds and measurements.

If this happens, delete `.next` and `node_modules`, then run `npm ci`. The lasting fix is to keep the repository in a folder that doesn't sync.

## Unit tests

Vitest, in `tests/`. Fast (about 1 s) and in Node, with `fake-indexeddb` for storage.

| File | Covers |
| --- | --- |
| `units.test.ts` | Integer enforcement, mm parsing and formatting |
| `mapping.test.ts` | Screen specs, geometry, master and canvas calculation, independence of the three layouts |
| `validation.test.ts` | Each issue type, exact overlap reporting, severity order |
| `ops.test.ts` | Impossible configurations, screen operations, snapping, alignment, viewport |
| `exports.test.ts` | Scene geometry, SVG, PNG header, manifest, report, Resolume adapter and package |
| `persistence.test.ts` | File round trip, corrupted data, IndexedDB, revision conflicts |
| `history.test.ts` | Undo history core: order, redo clearing, merging repeats, limit, save revision kept; undo and redo shortcuts |
| `motion.test.ts` | Motion Lab: clock and frame boundaries at every rate, deterministic patterns, scan and grid positions, continuity across screen edges, preview regions reusing mapping coordinates, overlap marks per view, metrics, preview resolution, wheel |
| `motion-store.test.ts` | Motion Lab playback never changes the project, its history or save state; playback starts when the preview is ready |
| `label-layout.test.ts` | Live preview labels never cover each other, stay inside their screen or overlap, and are dropped rather than stacked when there's no room |
| `examples.test.ts` | Every gallery example matches its catalog entry, has no errors, builds identically each time and survives a file round trip. Festival Main Stage marks its shared band and matches the committed file in `examples/` |
| `depth-engine.test.ts` | Depth Studio: config validation and clamping, exact loop frame counts and closure at every rate, the LED plane's edges landing on the image's edges for any shape and viewer, back-wall scale and vanishing point, seeded particles (same seed, stable when the count grows, back at the start after one loop at any speed, inside the room), and targets read from the mapping |
| `store-history.test.ts` | Undo and redo through the real store and IndexedDB for every kind of edit, plus saving after undo, selection and project switching |
| `design-calibration.test.ts` | Identification and calibration frames: targets read from the resolved mapping, whole-pixel geometry, border, crosshair, seams and grid at hand-worked positions, exact reference colors, labels never clipped or overlapping at 17 screen shapes and in every example, identifiers kept where screens share pixels, logo aspect ratio and placement |

**Rules**
- Engines and exports get unit tests, with values worked out by hand rather than copied from output.
- Test the error message when it's the point: users act on those messages.
- Shared fixtures in `tests/helpers.ts`: `threeScreenProject()` gives a known 2432 × 768 project. `motionLabProject()` gives the Motion Lab acceptance project: three screens of different resolutions and stage positions, two sharing part of one canvas with an intentional overlap, and one on its own canvas. `npm run perf:engines` also writes it as the `motion` fixture. `festivalMainStage()` gives Festival Main Stage, a realistic six-screen show: Center Wall 3072 × 1536 with a Header sharing its top band, two IMAGs, a Ribbon and a DJ Booth on its own canvas, across two outputs, on a 5120 × 1664 master. Both builders live in `src/examples/`, with the rest of the gallery, and are re-exported from `tests/helpers.ts`.
- **Example project:** `examples/festival-main-stage.pixellab.json` is the same project as a file, for importing into the app ("Import project file" in the project menu) in demos and manual checks. `examples.test.ts` fails if the file and the builder drift apart, for example after a schema change; regenerate it with `UPDATE_EXAMPLES=1 npx vitest run tests/examples.test.ts` and review the diff.

## Not covered by unit tests

| Area | How it's checked today |
| --- | --- |
| Konva canvas, gestures, dialogs, keyboard shortcuts | Manual acceptance run |
| PNG pixels in a real browser | Manual acceptance run |
| Depth Studio shaders and WebGL rendering | Looked at in a real browser: depth with particles off, 16:9, ultrawide and portrait framing, guides matching the room. Rendered pixels aren't compared automatically yet |
| Resolume behaviour | [Slice values and MP4 cut checked once by hand in Arena 7.28.1, macOS](../integrations/RESOLUME.md#o11-checked-in-arena-7281-2026-11-24) |

Automated browser tests are a [Phase 1](../product/ROADMAP.md#phase-1-mapping-studio) decision. They'd add a dependency, so they need a stated reason first.

## Manual acceptance run

Run against a production build (`npm run build && npm start`) when canvas, state, persistence or exports change.

1. Create a project.
2. Add a screen with a generic cabinet, and another with a new custom cabinet. Saving the cabinet returns to Add screen with it selected.
3. With a 128 × 128 cabinet, add Left 4×6, Center 12×6 and Right 3×5.
   - **Expect:** master canvas **2432 × 768**, with Right at x = 2048.
4. Drag Right onto Center.
   - **Expect:** an overlap error with its exact area, and mapping exports disabled. The technical report and project file stay enabled.
5. Drag Right back. It snaps to (2048, 0). Arrow keys move it 1 px, Shift + arrow 10 px.
6. Open Preview and check the size shown. Check the Physical view (mm) and the Output view.
7. Export PNG, SVG, manifest and Resolume package.
   - **Expect:** the PNG is exactly 2432 × 768. White border pixels at x = 511, 512, 2047 and 2048. Row y = 639 is white under Right, and y = 640 is background.
   - **Expect:** the zip contains README, manifest, CSV, report, project file and all pixel maps.
8. Export the project file, reload, and export it again.
   - **Expect:** the two files are byte-identical.
9. Duplicate the project, open the original from the list, and delete the copy after confirming.
10. Undo and redo with ⌘Z and ⇧⌘Z:
    - Delete a screen, then undo and redo it. Drag a screen, then undo it.
    - Press an arrow key several times quickly. **Expect:** one undo returns the screen to where it started.
    - Change columns and the cabinet in the inspector, and a mapping setting such as "Same as content position". Undo each.
    - Type in a text field without applying it, then press ⌘Z. **Expect:** only the typed text is undone, not the project.
    - Reload after undoing. **Expect:** the project reopens as it was left, and Undo is disabled, because history isn't stored.
11. Motion Lab, with the `motion` fixture imported:
    - Open Live preview. **Expect:** playback starts, Preview shows a measured rate, Late and Skipped stay at 0.
    - On Physical, Content and Output: content moves across all three screens, nothing is drawn outside them, and the shared area is marked on both screens that show it.
    - Change the target rate and speed. **Expect:** the frame counter advances at rate × speed.
    - Pause, then Restart. **Expect:** the frame holds, then shows 000000.
    - Switch back to Mapping and export the project file. **Expect:** byte-identical to an export made before opening Live preview.
    - Clear "Can share pixels" on one shared screen. **Expect:** the overlap turns red and Checks shows the error, while playback continues. Undo it.

## Fast map engine (Product Design)

`tests/design-fast-map-*.test.ts`, shared data in `tests/design-fast-map-fixtures.ts`.

- **Parser:** tables of good and bad lines, spreadsheet separators, Spanish names with accents, and the HP Stage list: 8 screens, 1024×128, 256×768, 128×512, 960×576, 128×512, 256×768, 512×128, 1792×128, once 500×500 is chosen for lines without a size. Without that choice the same list is an error on each line that could be two cabinets.
- **Packing:** 40 seeded lists of up to 60 screens. No slice overlaps or leaves its output, every slice is 1:1, the same input gives the same result.
- **Edits:** swap twice is the identity; same content in all four combinations of "Same as content position"; one undo restores exactly, through the store.
- **Bytes:** `tests/fixtures/fast-map-export-hashes.json` holds hashes of the manifest, report, SVG maps and slice CSV of every fixture, built on main `b433074` before Fast map. Regenerate only on purpose: `UPDATE_FAST_MAP_HASHES=1 npx vitest run tests/design-fast-map-ops.test.ts`.
- **Mutation check, 2026-11-25:** 13 deliberate bugs, 12 caught. The miss: dropping the packer's fallback orders. They only improve how tightly screens pack, and no test asks for that yet.

Performance measurement is covered in [PERFORMANCE](PERFORMANCE.md).

## Guided LED flow (Product Design)

`tests/design-guided-led.test.ts`, with the plenary constructivo in `tests/fixtures/plenary/` (made by `scripts/fixtures/make-plenary-drawing.py`: five screens 3.5, 6, 14, 6 and 3.5 m wide, 3.5 m high, gaps 1, 1.5, 1.5 and 1 m, at 1:100).

- **Dimension labels:** `3.5`, `3,50 m`, `6000`, `350 cm`… to integer µm, with the unit reported as assumed when the label has none; non-dimensions refused.
- **Vector PDF:** pdf.js (in Node, the same reader the app uses) reads the five screens, their widths, heights and the four gaps, all marked "read", with no unused label.
- **PNG, manual path:** screens drawn on the image and values typed give the same layout as the PDF.
- **Questions:** a missing gap or a guessed height becomes a question naming the screens; an answer or a yes clears it.
- **Whole cabinets:** Generic 500×500 P3.91 gives 7/12/28/12/7 × 7, 896/1536/3584/1536/896 × 896 px, 8448 px in all. 3.6 m asks; down, up and keep each give what they say, keep with a warning.
- **Pixel map:** two 3840 × 2160 outputs, no overlap, nothing outside; master side by side; stage with the drawing's gaps; pinned outputs; a 1920 × 1080 output refuses the 3584 px centre; deterministic; saved answers round-trip through the project file at the same `SCHEMA_VERSION`.
- **Test cards:** one per output at its exact size, one per screen; every one of the 462 cabinets carries `C·R3·C12`-style id inside its own cabinet, on output and screen cards; each screen card names its screen and has the TOP mark; testing one screen keeps the output size and draws only that screen.
- **Unchanged:** existing calibration frames were compared node for node against the previous `frame.ts` (38 frames, three example projects, both modes) before committing; the existing export hash tests still pass.

Browser (1280 px, in-app Chromium): the whole flow from the start of a new LED project with the PDF to the ZIP, PNG headers checked at 4096 × 2160; the image path with drawn screens, typed values and a 3.6 m rounding choice; reopening restores answers and the drawing. Not run in Electron.

**Screens larger than one output** (`tests/design-guided-led-split.test.ts`): the P2.6 plenary (Yestech MG6S, 192 px) at 3840 × 2160 reports only the centre ("5376 px wide; one output is 3840 px"); cuts on whole cabinets give 14 + 14 (equal), 20 + 8 (as many as fit) or a chosen column, refusing a part wider than an output; the parts cover every pixel column of the screen exactly once; with the centre in halves, 4 outputs hold everything with no overlap and nothing outside; VX1000 at 6.5 M px (unchecked) needs 3 by total and 4 with each output on one unit. P3.91 raises no question. Browser: the same case at 1280 px through to the split review. Saving a split screen is not built: it needs a project model change (see PR #77).

**Schema 3** (`tests/design-schema-v3.test.ts`, more in `tests/design-guided-led-split.test.ts`): a schema 2 file (`tests/fixtures/festival-main-stage.schema-2.pixellab.json`) loads with only the version changed and maps identically; parts, rotation and flip round-trip; bad splits (through a cabinet, overlapping, not covering) are refused; a resize joins a split; polygon overlap clears what a bounding box would hit; the P2.6 plenary split into 3840 × 2160 outputs (equal halves and as many as fit) is ready with every screen pixel in exactly one part, every part inside an output and no overlaps; the Resolume CSV has one row per part; test cards carry all 28 × 7 centre cabinet ids, continuing across the cut (C·R1·C14 | C·R1·C15); a 45° screen gives orientation 0.785398 and corners within 0.01 px of a rotation about the centre; mirror is written. Export hash tests unchanged.

## Slice detector and Import pixel map (Mapping)

`tests/mapping-slice-detect.test.ts`, images painted in the test (no PNG fixture).

- **Exact bounds:** one screen, touching screens of three colours split exactly at the colour change, two screens of the same colour kept apart, screens touching every image edge, 20 seeded maps of up to 12 random non-overlapping screens found exactly.
- **Noise:** a 1 px blended seam between touching screens and a blended ring around a screen are ignored (no patch at most 2 px thick is a screen) and the edges next to them are flagged soft; specks and a 3 px line are ignored and counted; a small label and a dead pixel inside a screen are holes under the 2 % limit; colour jitter within the tolerance joins, colours further apart stay apart; dark and transparent pixels are background.
- **Ambiguous, never guessed:** an L-shaped overlap of two colours, a same-colour L and a 4 px outline are reported with a reason, not imported.
- **Refused:** wrong data length, no pixels, too large, bad options, a photo-like image (more than 65,536 colours).
- **Import:** a 1920×1080 map becomes 4×6, 8×6 and 3×5 screens of 128 px cabinets at exactly the detected output rectangles, content in the same place, stage at 500 mm per 128 px, every slice explicit; the result passes the project schema. A 100×100 rectangle isn't whole cabinets and blocks with the division shown. Adding next to existing screens leaves them unchanged; importing into an output they already use blocks on the overlap. Notes for soft edges, holes and an output of another size. Cabinets ranked by how many rectangles they divide.

Undo is the store's `edit()`: the whole import is one edit. Checked in the browser (below), not in a unit test.

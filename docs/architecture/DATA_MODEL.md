# Data Model

Authoritative types: [`src/domain/model.ts`](../../src/domain/model.ts) and [`units.ts`](../../src/domain/units.ts). Runtime validation: [`src/persistence/schema.ts`](../../src/persistence/schema.ts).

## Units and coordinate spaces

All coordinates have their origin top-left, with +x right and +y down.

| Space | Unit | Meaning |
| --- | --- | --- |
| `stage` | Integer µm | Physical stage plan. May be negative |
| `master` | Integer px | Master canvas, which is the Resolume composition |
| `canvas` | Integer px | Local to one content canvas |
| `output` | Integer px | Local to one video output |

`Px` and `Um` are branded integers. Their constructors throw rather than round. `PixelRect<S>` tags a rectangle with its space.

## Project

```
Project
├── schemaVersion, id
├── meta       name, client, venue, notes, createdAt, updatedAt, revision
├── cabinets[] id, name, widthUm, heightUm, pixelsX, pixelsY, nominalPitchUm, source
├── physical   PHYSICAL LAYOUT
│   ├── screens[] id, name, cabinetId, columns, rows, groupId, color, stageX, stageY
│   └── groups[]  id, name
├── content    CONTENT LAYOUT
│   ├── master    { mode: auto } or { mode: fixed, width, height }
│   ├── canvases[] id, name, originX, originY
│   └── regions[]  screenId, canvasId, x, y, allowOverlap, rotation?, flip?   (rotation, flip: schema 3)
├── output     OUTPUT MAPPING
│   ├── outputs[] id, name, sizing (as master)
│   └── slices[]  screenId, outputId, followsContent, x, y, parts?   (parts: schema 3)
│                   parts[] outputId, x, y, source { x, y, width, height } in the screen's pixels
└── modules    { [moduleId]: { version, data } }   saved module data, from schema 2
```

**Module data.** Each module owns the format of its `data` and its own `version`. The project schema checks only the envelope; the module parses the rest, through `src/modules/module-data.ts`. Schema 1 projects upgrade on read with an empty `modules`.

**Split screens, rotation and mirror (schema 3).** A slice with `parts` is split across outputs: each part is a region of the screen on whole cabinets, placed 1:1 in its own output, and together the parts are exactly the screen. The slice's own `outputId`, `x` and `y` then repeat the first part. A region's `rotation` (degrees, clockwise on screen, about its centre) and `flip` (`none`, `h`, `v`, `hv`) say how the screen reads its content; its output stays a straight 1:1 rectangle. All three are optional and written only when set, so schema 2 files upgrade by changing only `schemaVersion`.
Module data in use, none of which changes the mapping or any mapping export:
- `modules["scenes"]` v1: `{ active, scenes: [{ id, name, base, overrides: [{ screenId, sourceId }] }], stagePoses: { [screenId]: "closed" | "open" } }`. Source ids are the Live preview's: a pattern id or `source:<id>`. Parsed by `src/engines/content/scenes.ts`.
- `modules["mask"]` v1: `{ canvases: { [canvasId]: { enabled, polygons: [[x, y, …]] } } }`, polygons in canvas pixels. A pixel is inside when its centre is inside any polygon (even-odd per polygon). A PNG mask stays in this browser's IndexedDB (`playground-pixel-lab-masks`) and is never saved in the project. Parsed by `src/engines/content/mask.ts`.
- `modules["brand"]` v1: `{ name, primary, accent, logo: { src, width, height } | null }`. Colours `#RRGGBB` upper case; `name` at most 60 characters. The logo is a PNG data URL resized at import to at most 1024 px on its longer side and 900 000 characters, so it stays inside the project file and under the output window's 1 MiB settings limit. Applied to the test card and Wall Build only while a logo is set. Parsed by `src/engines/content/brand.ts`. Storage choice: proposal in the brand kit PR, not yet a project-wide media decision.

## Derived values

Computed by `resolveMapping`, never stored.

| Value | Calculation |
| --- | --- |
| Screen pixels | Cabinet pixels × columns or rows |
| Screen physical size | Cabinet µm × columns or rows |
| Region size | Always the screen's pixels, so 1:1 |
| Master position | Canvas origin + region position |
| Output position | Master position if `followsContent`, otherwise the slice's x and y |
| Parts | `parts[]` on every resolved screen: the slice's parts, or one part that is the whole screen; `outputRect` is the first part's |
| Rotated region | `masterCorners`: the region's corners turned about its centre; an unrotated region's are its rectangle's |
| Automatic master or output size | From (0, 0) to the furthest edge |
| Canvas bounds | Tight bounding box of its regions |

## Invariants

Checked by [`engines/project-ops.ts`](../../src/engines/project-ops.ts) on edits, and by `engines/validation.ts` on the whole project.

- Every screen has one region and one slice. Deleting a screen removes both, and any group left empty.
- A project keeps at least one canvas and one output.
- Regions may overlap only if both have `allowOverlap`; a rotated region is compared by its real polygon. Slices and parts on one output may never overlap.
- A split screen's parts lie on whole cabinets, don't overlap, and together are the screen. Resizing the screen or changing its cabinet joins it back into one slice.
- A cabinet in use, or a canvas or output with screens, can't be removed.
- Nominal pitch is reference only, and never determines resolution.
- A project holds its own copy of each cabinet, so editing the library can't change a saved show.

## Persistence

IndexedDB database `playground-pixel-lab`, version 1, with object stores `projects` and `cabinets`. `ProjectRepository` is the storage boundary:

| Behaviour | Detail |
| --- | --- |
| Atomic save with revision check | `save(project, expectedRevision)` raises a conflict rather than overwriting another tab's work |
| Autosave | 400 ms after the last edit, one save at a time. ⌘S saves at once |
| Unreadable records | Skipped in the list, never deleted |

Motion Lab settings and playback state are never stored, in the project or elsewhere.

## File format

Project files (`.pixellab.json`):

```json
{ "format": "playground-pixel-lab/project", "project": { } }
```

Importing always creates a new project. A file from a newer schema is refused with a clear message.

The mapping manifest (`format: "playground-pixel-lab/mapping-manifest"`, version 1) is built by [`exports/manifest.ts`](../../src/exports/manifest.ts). It's for downstream tools, with lengths in millimetres, and can't be reopened as a project.

## Changing the schema

1. Bump `SCHEMA_VERSION` in `domain/model.ts`.
2. Add an upgrade step to `migrate()` in `persistence/schema.ts`.
3. Add a test that loads a stored document from the previous version.

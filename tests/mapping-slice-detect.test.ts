import { describe, expect, it } from "vitest";
import { buildSliceImport, DEFAULT_DETECT_OPTIONS, detectSlices, rankCabinets, sliceRows, type RgbaImage } from "@/engines/slice-detect";
import { resolveMapping } from "@/engines/mapping";
import * as ops from "@/engines/project-ops";
import { DomainError } from "@/engines/project-ops";
import { parseProjectFile, serializeProject } from "@/persistence/schema";
import { CAB, testContext, threeScreenProject } from "./helpers";

type RGB = readonly [number, number, number];
const RED: RGB = [255, 0, 0];
const GREEN: RGB = [0, 255, 0];
const BLUE: RGB = [0, 0, 255];
const WHITE: RGB = [255, 255, 255];

/** A black image with helpers to paint it. */
function canvas(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data[i * 4 + 3] = 255;
  const set = (x: number, y: number, [r, g, b]: RGB, a = 255) => {
    const i = (y * width + x) * 4;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  };
  const fill = (x: number, y: number, w: number, h: number, c: RGB) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, c);
  };
  const image = (): RgbaImage => ({ width, height, data });
  return { set, fill, image, data };
}

const bounds = (r: { x: number; y: number; width: number; height: number }) => [r.x, r.y, r.width, r.height];

describe("detectSlices", () => {
  it("finds one rectangle with exact integer bounds", () => {
    const c = canvas(64, 48);
    c.fill(5, 7, 30, 20, RED);
    const d = detectSlices(c.image());
    expect(d.width).toBe(64);
    expect(d.height).toBe(48);
    expect(d.rects.map(bounds)).toEqual([[5, 7, 30, 20]]);
    expect(d.rects[0].color).toBe("#ff0000");
    expect(d.rects[0].holes).toBe(0);
    expect(d.rects[0].softEdges).toEqual([]);
    expect(d.ambiguous).toEqual([]);
    expect(d.ignoredPixels).toBe(0);
  });

  it("splits touching screens of different colours exactly at the colour change", () => {
    const c = canvas(100, 40);
    c.fill(0, 0, 40, 40, RED);
    c.fill(40, 0, 30, 40, GREEN);
    c.fill(70, 10, 30, 20, BLUE);
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([
      [0, 0, 40, 40],
      [40, 0, 30, 40],
      [70, 10, 30, 20],
    ]);
    expect(d.rects.every((r) => r.softEdges.length === 0)).toBe(true);
    expect(d.ambiguous).toEqual([]);
  });

  it("keeps two separate screens of the same colour apart", () => {
    const c = canvas(80, 20);
    c.fill(0, 0, 20, 20, RED);
    c.fill(50, 0, 30, 20, RED);
    expect(detectSlices(c.image()).rects.map(bounds)).toEqual([
      [0, 0, 20, 20],
      [50, 0, 30, 20],
    ]);
  });

  it("finds rectangles touching every image edge", () => {
    const c = canvas(32, 32);
    c.fill(0, 0, 32, 32, BLUE);
    expect(detectSlices(c.image()).rects.map(bounds)).toEqual([[0, 0, 32, 32]]);
  });

  it("ignores an anti-aliased seam between touching screens and flags the soft edges", () => {
    const c = canvas(81, 30);
    c.fill(0, 0, 40, 30, RED);
    for (let y = 0; y < 30; y++) c.set(40, y, [128, 128, 0]); // a blend of red and green
    c.fill(41, 0, 40, 30, GREEN);
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([
      [0, 0, 40, 30],
      [41, 0, 40, 30],
    ]);
    expect(d.rects[0].softEdges).toEqual(["right"]);
    expect(d.rects[1].softEdges).toEqual(["left"]);
    expect(d.ignoredPixels).toBe(30);
  });

  it("ignores a soft ring of blended pixels around a screen", () => {
    const c = canvas(40, 40);
    c.fill(9, 9, 22, 22, [128, 0, 0]);
    c.fill(10, 10, 20, 20, RED);
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[10, 10, 20, 20]]);
    expect(d.rects[0].softEdges).toEqual(["top", "right", "bottom", "left"]);
  });

  it("ignores isolated noise below the size limits", () => {
    const c = canvas(64, 64);
    c.fill(10, 10, 20, 20, RED);
    c.set(50, 50, WHITE);
    c.set(51, 50, WHITE);
    c.fill(40, 2, 3, 30, GREEN); // too narrow
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[10, 10, 20, 20]]);
    expect(d.ignoredPixels).toBe(2 + 90);
  });

  it("treats a small label inside a screen as holes, under the limit", () => {
    const c = canvas(200, 100);
    c.fill(0, 0, 200, 100, RED);
    c.fill(90, 45, 10, 5, WHITE); // 50 px of 20000: 0.25 %
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[0, 0, 200, 100]]);
    expect(d.rects[0].holes).toBe(50);
  });

  it("treats a large label inside a screen as part of it, not a screen of its own", () => {
    const c = canvas(600, 400);
    c.fill(0, 0, 512, 384, RED);
    c.fill(40, 40, 60, 12, WHITE); // 720 px: big enough to be a patch, small next to the screen
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[0, 0, 512, 384]]);
    expect(d.rects[0].holes).toBe(720);
    expect(d.ambiguous).toEqual([]);
  });

  it("keeps a large screen drawn inside another as an overlap, not a label", () => {
    const c = canvas(300, 300);
    c.fill(0, 0, 300, 300, RED);
    c.fill(100, 100, 100, 100, GREEN); // 11 % of the outer: too big for a label
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[100, 100, 100, 100]]);
    expect(d.ambiguous.map((a) => a.reason)).toEqual(["overlap"]);
  });

  it("treats a dead pixel inside a screen as a hole", () => {
    const c = canvas(50, 50);
    c.fill(0, 0, 50, 50, GREEN);
    c.set(25, 25, [0, 0, 0]);
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[0, 0, 50, 50]]);
    expect(d.rects[0].holes).toBe(1);
  });

  it("reports an L-shaped overlap as ambiguous instead of guessing", () => {
    const c = canvas(60, 60);
    c.fill(0, 0, 40, 40, RED);
    c.fill(20, 20, 40, 40, GREEN); // green drawn over red's corner
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[20, 20, 40, 40]]);
    expect(d.ambiguous).toHaveLength(1);
    expect(d.ambiguous[0]).toMatchObject({ x: 0, y: 0, width: 40, height: 40, color: "#ff0000", reason: "overlap", others: ["#00ff00"] });
    expect(d.ambiguous[0].fill).toBeCloseTo(1200 / 1600, 10);
  });

  it("ignores a thin outline as noise, and flags the soft edges of the screen inside it", () => {
    const c = canvas(50, 50);
    c.fill(5, 5, 40, 40, WHITE);
    c.fill(6, 6, 38, 38, RED);
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[6, 6, 38, 38]]);
    expect(d.rects[0].softEdges).toEqual(["top", "right", "bottom", "left"]);
    expect(d.ignoredPixels).toBe(40 * 40 - 38 * 38);
  });

  it("reports a thick outline as not rectangular", () => {
    const c = canvas(50, 50);
    c.fill(5, 5, 40, 4, BLUE);
    c.fill(5, 41, 40, 4, BLUE);
    c.fill(5, 5, 4, 40, BLUE);
    c.fill(41, 5, 4, 40, BLUE);
    const d = detectSlices(c.image());
    expect(d.rects).toEqual([]);
    expect(d.ambiguous.map((a) => [a.reason, ...bounds(a)])).toEqual([["not-rectangular", 5, 5, 40, 40]]);
  });

  it("reports a same-colour L shape as not rectangular", () => {
    const c = canvas(50, 50);
    c.fill(0, 0, 40, 10, RED);
    c.fill(0, 10, 10, 30, RED);
    const d = detectSlices(c.image());
    expect(d.rects).toEqual([]);
    expect(d.ambiguous[0]).toMatchObject({ reason: "not-rectangular", x: 0, y: 0, width: 40, height: 40 });
  });

  it("joins colour jitter within the tolerance, and splits colours beyond it", () => {
    const c = canvas(40, 20);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) c.set(x, y, [250 - ((x * 7 + y * 3) % 5), 3 + ((x + y) % 4), 0]);
    expect(detectSlices(c.image()).rects.map(bounds)).toEqual([[0, 0, 40, 20]]);

    const two = canvas(40, 20);
    two.fill(0, 0, 20, 20, [200, 0, 0]);
    two.fill(20, 0, 20, 20, [190, 0, 0]);
    expect(detectSlices(two.image()).rects.map(bounds)).toEqual([
      [0, 0, 20, 20],
      [20, 0, 20, 20],
    ]);
    expect(detectSlices(two.image(), { colorTolerance: 10 }).rects.map(bounds)).toEqual([[0, 0, 40, 20]]);
  });

  it("treats dark and transparent pixels as background", () => {
    const c = canvas(40, 20);
    c.fill(0, 0, 40, 20, [20, 20, 20]); // dark grey, under the background level
    c.fill(2, 2, 10, 10, RED);
    for (let y = 0; y < 20; y++) for (let x = 20; x < 40; x++) c.set(x, y, WHITE, 0); // transparent white
    const d = detectSlices(c.image());
    expect(d.rects.map(bounds)).toEqual([[2, 2, 10, 10]]);
    expect(d.ignoredPixels).toBe(0);
  });

  it("is exact for many random non-overlapping screens", () => {
    let seed = 12345;
    const rand = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed % n;
    };
    for (let round = 0; round < 20; round++) {
      const W = 300, H = 200;
      const c = canvas(W, H);
      const placed: number[][] = [];
      for (let k = 0; k < 40 && placed.length < 12; k++) {
        const w = 8 + rand(60), h = 8 + rand(60), x = rand(W - w), y = rand(H - h);
        if (placed.some(([px, py, pw, ph]) => x < px + pw && px < x + w && y < py + ph && py < y + h)) continue;
        placed.push([x, y, w, h]);
        const n = placed.length;
        c.fill(x, y, w, h, [40 + n * 17, 255 - n * 13, (n * 61) % 256]);
      }
      const d = detectSlices(c.image(), { colorTolerance: 0 });
      const sorted = placed.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      expect(d.rects.map(bounds)).toEqual(sorted);
      expect(d.ambiguous).toEqual([]);
    }
  });

  it("gives the same result for the same image", () => {
    const c = canvas(64, 32);
    c.fill(0, 0, 32, 32, RED);
    c.fill(32, 0, 32, 32, GREEN);
    expect(detectSlices(c.image())).toEqual(detectSlices(c.image()));
  });

  it("refuses bad input and options", () => {
    expect(() => detectSlices({ width: 2, height: 2, data: new Uint8Array(15) })).toThrow(DomainError);
    expect(() => detectSlices({ width: 0, height: 2, data: new Uint8Array(0) })).toThrow(/no pixels/);
    expect(() => detectSlices({ width: 20000, height: 1, data: new Uint8Array(80000) })).toThrow(/largest side/);
    expect(() => detectSlices({ width: 8192, height: 8192, data: new Uint8Array(4) })).toThrow(/largest image/);
    const c = canvas(4, 4);
    expect(() => detectSlices(c.image(), { colorTolerance: 1.5 })).toThrow(/whole number/);
    expect(() => detectSlices(c.image(), { maxHoleFraction: 0.9 })).toThrow(/Hole limit/);
    expect(DEFAULT_DETECT_OPTIONS.minSide).toBeGreaterThan(1);
  });

  it("refuses a photo-like image instead of returning thousands of rectangles", () => {
    const c = canvas(300, 300);
    for (let i = 0; i < 300 * 300; i++) c.set(i % 300, Math.floor(i / 300), [i & 255, (i >> 8) & 255, 64 + ((i >> 16) & 255)]);
    expect(() => detectSlices(c.image())).toThrow(/photo or a gradient/);
  });
});

describe("buildSliceImport", () => {
  const ids = () => {
    let n = 0;
    return { newId: () => `si-${++n}`, now: () => "2026-11-28T00:00:00.000Z" };
  };
  /** A 1920×1080 map: three screens of 128 px cabinets, touching, plus one that isn't whole cabinets. */
  function map() {
    const c = canvas(1920, 1080);
    c.fill(0, 0, 512, 768, RED);
    c.fill(512, 0, 1024, 768, GREEN);
    c.fill(1536, 128, 384, 640, BLUE);
    c.fill(0, 900, 100, 100, WHITE);
    return detectSlices(c.image());
  }

  it("turns rectangles into whole-cabinet screens placed exactly where they were", () => {
    const detection = map();
    const project = ops.createProject({ name: "Map" }, testContext());
    const build = buildSliceImport(project, detection, { mode: "replace", cabinet: CAB, output: { kind: "new" }, selected: [0, 1, 2] }, ids());
    expect(build.blocking).toEqual([]);
    expect(build.ready).toBe(true);
    const mapping = resolveMapping(build.project!);
    expect(mapping.outputs).toHaveLength(1);
    expect([mapping.outputs[0].width, mapping.outputs[0].height]).toEqual([1920, 1080]);
    expect(build.project!.output.outputs[0].id).toBe(project.output.outputs[0].id);
    const out = build.screenIds.map((id) => mapping.screens.find((s) => s.screenId === id)!);
    expect(out.map((s) => bounds(s.outputRect))).toEqual([
      [0, 0, 512, 768],
      [512, 0, 1024, 768],
      [1536, 128, 384, 640],
    ]);
    expect(out.map((s) => bounds(s.masterRect))).toEqual(out.map((s) => bounds(s.outputRect)));
    expect(build.project!.physical.screens.map((s) => [s.name, s.columns, s.rows])).toEqual([
      ["Screen 1", 4, 6],
      ["Screen 2", 8, 6],
      ["Screen 3", 3, 5],
    ]);
    // Stage: 128 px is 500 mm, so pixel positions map exactly.
    expect(out.map((s) => [s.stage.x, s.stage.y])).toEqual([
      [0, 0],
      [2_000_000, 0],
      [6_000_000, 500_000],
    ]);
    expect(build.project!.output.slices.every((s) => !s.followsContent)).toBe(true);
    // The result is a valid stored project.
    expect(parseProjectFile(serializeProject(build.project!)).id).toBe(project.id);
  });

  it("says which rectangles aren't whole cabinets and blocks them", () => {
    const detection = map();
    const project = ops.createProject({ name: "Map" }, testContext());
    const rows = sliceRows(project, detection, CAB, "replace");
    expect(rows.map((r) => r.problem === null)).toEqual([true, true, true, false]);
    expect(rows[3].problem).toBe("100×100 isn't whole 128×128 cabinets (100 ÷ 128 = 0.78) (100 ÷ 128 = 0.78).");
    const build = buildSliceImport(project, detection, { mode: "replace", cabinet: CAB, output: { kind: "new" }, selected: [0, 3] }, ids());
    expect(build.ready).toBe(false);
    expect(build.project).toBeNull();
    expect(build.blocking[0]).toMatch(/^Screen 4: 100×100 isn't whole/);
  });

  it("blocks an empty selection and an unknown index", () => {
    const project = ops.createProject({ name: "Map" }, testContext());
    expect(buildSliceImport(project, map(), { mode: "replace", cabinet: CAB, output: { kind: "new" }, selected: [] }, ids()).blocking).toEqual(["Choose at least one rectangle to import."]);
    expect(() => buildSliceImport(project, map(), { mode: "replace", cabinet: CAB, output: { kind: "new" }, selected: [9] }, ids())).toThrow(/No detected rectangle 10/);
  });

  it("adds next to existing screens with fresh names, and blocks an overlap in a shared output", () => {
    const { project } = threeScreenProject();
    const detection = map();
    const firstOutput = project.output.outputs[0].id;
    const overlap = buildSliceImport(project, detection, { mode: "add", cabinet: CAB, output: { kind: "existing", id: firstOutput }, selected: [0] }, ids());
    expect(overlap.ready).toBe(false);
    expect(overlap.blocking.length).toBeGreaterThan(0);

    const fresh = buildSliceImport(project, detection, { mode: "add", cabinet: CAB, output: { kind: "new" }, selected: [0, 1, 2] }, ids());
    expect(fresh.blocking).toEqual([]);
    const p = fresh.project!;
    expect(p.physical.screens).toHaveLength(6);
    expect(p.physical.screens.slice(3).map((s) => s.name)).toEqual(["Screen 1", "Screen 2", "Screen 3"]);
    expect(p.output.outputs).toHaveLength(project.output.outputs.length + 1);
    const before = resolveMapping(project);
    const after = resolveMapping(p);
    // Existing screens don't move.
    for (const s of before.screens) expect(after.screens.find((a) => a.screenId === s.screenId)).toEqual(s);
    // New content starts right of the old.
    const right = Math.max(...before.screens.map((s) => s.masterRect.x + s.masterRect.width));
    expect(after.screens.find((s) => s.screenId === fresh.screenIds[0])!.masterRect.x).toBe(right);
  });

  it("notes soft edges, ignored pixels and an output size that differs", () => {
    const c = canvas(300, 200);
    c.fill(0, 0, 128, 128, RED);
    for (let y = 0; y < 128; y++) c.set(128, y, [128, 128, 0]);
    c.fill(10, 10, 4, 4, WHITE);
    const detection = detectSlices(c.image());
    const { project } = threeScreenProject();
    const second = ops.addOutput(project, "Spare", testContext());
    const sized = ops.updateOutput(second.project, second.outputId, { sizing: { mode: "fixed", width: 1920 as never, height: 1080 as never } });
    const build = buildSliceImport(sized, detection, { mode: "add", cabinet: CAB, output: { kind: "existing", id: second.outputId }, selected: [0] }, ids());
    expect(build.ready).toBe(true);
    expect(build.notes).toEqual([
      "Spare is 1920×1080 and the pixel map is 300×200. Positions are used as they are, nothing is scaled.",
      "Screen 1: blended pixels along its right edge. The real edge may be further out: check its size.",
      "Screen 1: 16 pixels inside it aren't its colour (labels or noise), ignored.",
    ]);
  });
});

describe("rankCabinets", () => {
  it("puts the cabinet most rectangles are whole multiples of first", () => {
    const c = canvas(1200, 600);
    c.fill(0, 0, 384, 384, RED); // 128 and 192 both divide
    c.fill(400, 0, 256, 256, GREEN); // 128 only
    c.fill(700, 0, 100, 100, BLUE); // neither
    const detection = detectSlices(c.image());
    const c192 = { ...CAB, id: "cab-192", pixelsX: 192 as never, pixelsY: 192 as never };
    const c100 = { ...CAB, id: "cab-100", pixelsX: 100 as never, pixelsY: 100 as never };
    const c7 = { ...CAB, id: "cab-7", pixelsX: 7 as never, pixelsY: 7 as never };
    expect(rankCabinets(detection, [c192, CAB, c100, c7]).map((r) => [r.cabinet.id, r.fits])).toEqual([
      ["cab-500", 2],
      ["cab-192", 1],
      ["cab-100", 1],
    ]);
  });
});

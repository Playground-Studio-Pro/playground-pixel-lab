import { describe, expect, it } from "vitest";
import {
  BAR_COLORS,
  CALIBRATION_PATTERNS,
  GEOMETRY_COLORS,
  movingBarStep,
  movingBarWidth,
  movingBarX,
  patternRects,
  PATTERN_FPS,
  rasterize,
  rampLevel,
  ringSpans,
  type PatternId,
} from "@/engines/content/calibration-patterns";
import { watermarkLayout, WATERMARK_MAX_SIZE, WATERMARK_MIN_SIZE } from "@/engines/content/watermark";

const px = (data: Uint8ClampedArray, width: number, x: number, y: number) => {
  const o = (y * width + x) * 4;
  return `#${[data[o], data[o + 1], data[o + 2]].map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("")}`;
};

const SIZES = [
  [1, 1],
  [7, 3],
  [128, 128],
  [192, 108],
  [500, 250],
  [1920, 1080],
  [3840, 360],
] as const;

describe("calibration patterns", () => {
  it("every pattern covers the screen with whole-pixel rectangles inside it", () => {
    for (const p of CALIBRATION_PATTERNS) {
      for (const [w, h] of SIZES) {
        const rects = patternRects(p.id, w, h, 37);
        for (const r of rects) {
          expect([r.x, r.y, r.w, r.h].every(Number.isInteger), `${p.id} ${w}x${h}`).toBe(true);
          expect(r.x >= 0 && r.y >= 0 && r.w >= 1 && r.h >= 1 && r.x + r.w <= w && r.y + r.h <= h, `${p.id} ${w}x${h} ${JSON.stringify(r)}`).toBe(true);
          expect(r.color).toMatch(/^#[0-9A-F]{6}$/);
        }
        // Every pixel painted at least once: no gap where the canvas shows through.
        const covered = new Uint8Array(w * h);
        for (const r of rects) for (let y = r.y; y < r.y + r.h; y++) covered.fill(1, y * w + r.x, y * w + r.x + r.w);
        expect(covered.every((v) => v === 1), `${p.id} ${w}x${h} has gaps`).toBe(true);
      }
    }
  });

  it("refuses sizes that aren't whole pixels", () => {
    expect(() => patternRects("white", 10.5, 4)).toThrow();
    expect(() => patternRects("white", 0, 4)).toThrow();
  });

  it("flat fields have one value everywhere", () => {
    const expected: Partial<Record<PatternId, string>> = { white: "#FFFFFF", red: "#FF0000", green: "#00FF00", blue: "#0000FF", "grey-75": "#BFBFBF", "grey-50": "#808080", "grey-25": "#404040", black: "#000000" };
    for (const [id, color] of Object.entries(expected)) {
      expect(patternRects(id as PatternId, 64, 32)).toEqual([{ x: 0, y: 0, w: 64, h: 32, color }]);
    }
  });

  it("colour bars split the width into eight whole bars over an 11-step grey scale", () => {
    const [w, h] = [1920, 1080];
    const data = rasterize(patternRects("bars", w, h), w, h);
    BAR_COLORS.forEach((c, i) => expect(px(data, w, i * 240 + 120, 10)).toBe(c));
    expect(px(data, w, 239, 0)).toBe("#FFFFFF");
    expect(px(data, w, 240, 0)).toBe("#FFFF00");
    expect(px(data, w, 0, 809)).toBe("#FFFFFF");
    expect(px(data, w, 0, 810)).toBe("#000000");
    expect(px(data, w, w - 1, h - 1)).toBe("#FFFFFF");
    expect(px(data, w, Math.floor((5.5 * w) / 11), h - 1)).toBe("#808080");
  });

  it("ramps run from 0 at the first pixel to 255 at the last, never going down", () => {
    for (const len of [2, 100, 256, 1920]) {
      const h = patternRects("ramp-h", len, 3);
      const data = rasterize(h, len, 3);
      expect(px(data, len, 0, 1)).toBe("#000000");
      expect(px(data, len, len - 1, 1)).toBe("#FFFFFF");
      let last = -1;
      for (let x = 0; x < len; x++) {
        const v = data[x * 4];
        expect(v).toBe(rampLevel(x, len));
        expect(v).toBeGreaterThanOrEqual(last);
        last = v;
      }
      const v = rasterize(patternRects("ramp-v", 3, len), 3, len);
      expect(v[(len - 1) * 3 * 4]).toBe(255);
      expect(v[0]).toBe(0);
    }
    // 256 px wide: one level per column.
    expect(patternRects("ramp-h", 256, 1)).toHaveLength(256);
  });

  it("the moving bar advances a fixed whole step per 60 fps content frame and wraps", () => {
    expect(PATTERN_FPS).toBe(60);
    const w = 1920;
    expect(movingBarWidth(w)).toBe(40);
    expect(movingBarStep(w)).toBe(16);
    expect(movingBarX(w, 0)).toBe(0);
    expect(movingBarX(w, 1)).toBe(16);
    // Crosses 1920 px in 120 frames, 2 s of 60 fps content.
    expect(movingBarX(w, 120)).toBe(0);
    const at = (frame: number) => rasterize(patternRects("moving-bar", w, 4, frame), w, 4);
    const f10 = at(10);
    expect(px(f10, w, 159, 2)).toBe("#000000");
    expect(px(f10, w, 160, 2)).toBe("#FFFFFF");
    expect(px(f10, w, 199, 2)).toBe("#FFFFFF");
    expect(px(f10, w, 200, 2)).toBe("#000000");
    // Near the right edge the bar wraps to the left.
    const f119 = at(119);
    expect(px(f119, w, w - 1, 0)).toBe("#FFFFFF");
    expect(px(f119, w, 0, 0)).toBe("#FFFFFF");
    expect(px(f119, w, 23, 0)).toBe("#FFFFFF");
    expect(px(f119, w, 24, 0)).toBe("#000000");
    let white = 0;
    for (let x = 0; x < w; x++) if (f119[x * 4] === 255) white++;
    expect(white).toBe(40);
  });

  it("geometry has a border on the outer pixels, a symmetric centre cross and a grid", () => {
    for (const [w, h] of [
      [1920, 1080],
      [501, 251],
    ]) {
      const data = rasterize(patternRects("geometry", w, h), w, h);
      for (const [x, y] of [
        [0, 0],
        [w - 1, 0],
        [0, h - 1],
        [w - 1, h - 1],
        [Math.floor(w / 3), 0],
        [0, Math.floor(h / 3)],
      ]) {
        expect(px(data, w, x, y)).toBe(GEOMETRY_COLORS.lines);
      }
      // The cross: the column(s) at the middle are white on a row away from the circles and grid.
      if (w % 2) expect(px(data, w, (w - 1) / 2, 3)).toBe("#FFFFFF");
      else {
        expect(px(data, w, w / 2 - 1, 3)).toBe("#FFFFFF");
        expect(px(data, w, w / 2, 3)).toBe("#FFFFFF");
        expect(px(data, w, w / 2 + 1, 3)).not.toBe("#FFFFFF");
      }
    }
    const data = rasterize(patternRects("geometry", 1920, 1080), 1920, 1080);
    expect(px(data, 1920, 135, 50)).toBe(GEOMETRY_COLORS.grid);
  });

  it("rings are symmetric, gap-free and the thickness asked for", () => {
    const [w, h] = [101, 101];
    const spans = ringSpans(50.5, 50.5, 50.5, 2, w, h, "#FFFFFF");
    const data = rasterize(spans, w, h);
    const on = (x: number, y: number) => data[(y * w + x) * 4] === 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) expect(on(x, y)).toBe(on(w - 1 - x, y));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) expect(on(x, y)).toBe(on(y, x));
    // On the middle row, the ring is exactly 2 px on each side and touches the edge.
    const row = Array.from({ length: w }, (_, x) => on(x, 50));
    expect(row.slice(0, 3)).toEqual([true, true, false]);
    expect(row.slice(-3)).toEqual([false, true, true]);
    // Every row the circle crosses has a lit pixel on its left half.
    for (let y = 0; y < h; y++) expect(row.length && Array.from({ length: 51 }, (_, x) => on(x, y)).some(Boolean)).toBe(true);
  });
});

describe("free-tier watermark", () => {
  it("sits inside the largest screen's bottom-right corner, on whole pixels", () => {
    const layout = watermarkLayout(3840, 1080, [
      { x: 0, y: 0, width: 1000, height: 500 },
      { x: 1920, y: 0, width: 1920, height: 1080 },
    ])!;
    expect(layout.size).toBe(38);
    const p = layout.plate;
    expect([p.x, p.y, p.width, p.height].every(Number.isInteger)).toBe(true);
    expect(p.x).toBeGreaterThan(1920);
    expect(p.x + p.width).toBeLessThan(3840);
    expect(p.y + p.height).toBeLessThan(1080);
    expect(p.width * p.height).toBeLessThan(1920 * 1080 * 0.02);
  });

  it("stays between its size limits and drops out on a screen too small for it", () => {
    expect(watermarkLayout(4096, 4096, [])!.size).toBe(WATERMARK_MAX_SIZE);
    expect(watermarkLayout(192, 108, [])!.size).toBe(WATERMARK_MIN_SIZE);
    expect(watermarkLayout(40, 20, [])).toBeNull();
  });

  it("picks the rightmost of equal screens, so it sits at the wall's outer corner", () => {
    const layout = watermarkLayout(3072, 768, [
      { x: 0, y: 0, width: 1536, height: 768 },
      { x: 1536, y: 0, width: 1536, height: 768 },
    ])!;
    expect(layout.plate.x).toBeGreaterThan(1536);
  });

  it("uses the measured text width when given", () => {
    const layout = watermarkLayout(1920, 1080, [], () => 100)!;
    expect(layout.plate.width).toBe(100 + 2 * Math.round(layout.size * 0.6));
  });
});

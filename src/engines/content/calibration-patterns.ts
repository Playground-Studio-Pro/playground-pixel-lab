/**
 * Calibration patterns for one screen, drawn at the screen's exact pixel size. Pure: no DOM, clock or randomness.
 * A pattern is a list of opaque rectangles on whole pixels, painted in order, so the same pattern and size give the
 * same pixels on any canvas at scale 1. Circles are rasterised here into one-row spans, never antialiased.
 *
 * The moving bar is content made to play at `PATTERN_FPS` content frames a second. It shows tearing and dropped
 * frames in the chain; it never measures the panel's refresh rate, which the processor sets.
 */

/** Content frames a second the moving bar is made for. Not a browser rate, not a panel refresh rate. */
export const PATTERN_FPS = 60;

export type PatternId =
  | "bars"
  | "white"
  | "red"
  | "green"
  | "blue"
  | "grey-75"
  | "grey-50"
  | "grey-25"
  | "black"
  | "ramp-h"
  | "ramp-v"
  | "moving-bar"
  | "geometry";

export interface PatternInfo {
  readonly id: PatternId;
  /** Short name for a button. */
  readonly label: string;
  /** One line on what to look for. */
  readonly check: string;
  /** True for the moving bar: it changes with the content frame. */
  readonly moving: boolean;
}

export const CALIBRATION_PATTERNS: readonly PatternInfo[] = [
  { id: "bars", label: "Colour bars", check: "Eight 100% bars over an 11-step grey scale, 0 to 100%. Check colour order and that every grey step is visible.", moving: false },
  { id: "white", label: "White", check: "Flat white field (255). Look for darker cabinets, colour shifts and dead pixels.", moving: false },
  { id: "red", label: "Red", check: "Flat red field (255, 0, 0). Every module should show the same red.", moving: false },
  { id: "green", label: "Green", check: "Flat green field (0, 255, 0). Every module should show the same green.", moving: false },
  { id: "blue", label: "Blue", check: "Flat blue field (0, 0, 255). Every module should show the same blue.", moving: false },
  { id: "grey-75", label: "Grey 75%", check: "Flat grey at 191. Uniformity at high grey.", moving: false },
  { id: "grey-50", label: "Grey 50%", check: "Flat grey at 128. Seams and cabinet colour differences show best here.", moving: false },
  { id: "grey-25", label: "Grey 25%", check: "Flat grey at 64. Low grey uniformity and banding.", moving: false },
  { id: "black", label: "Black", check: "All pixels off. Look for stuck-on pixels and light leaks.", moving: false },
  { id: "ramp-h", label: "Ramp H", check: "Grey ramp, 0 at the left to 255 at the right. It should be smooth, with no bands or colour tint.", moving: false },
  { id: "ramp-v", label: "Ramp V", check: "Grey ramp, 0 at the top to 255 at the bottom. It should be smooth, with no bands or colour tint.", moving: false },
  { id: "moving-bar", label: "Moving bar", check: `A white bar crossing the screen every 2 s, made for ${PATTERN_FPS} fps content. A split or jumping bar means tearing or dropped frames in the playback chain. It does not measure the panel's refresh rate.`, moving: true },
  { id: "geometry", label: "Geometry", check: "Grid, edge border, centre cross and circles. Circles must be round and the border must sit on the screen's outer pixels.", moving: false },
];

export function patternInfo(id: PatternId): PatternInfo {
  return CALIBRATION_PATTERNS.find((p) => p.id === id)!;
}

/** An opaque rectangle in the screen's own pixels. `color` is `#RRGGBB`. */
export interface PatternRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: string;
}

const hex2 = (v: number) => v.toString(16).padStart(2, "0").toUpperCase();
export const rgbHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const grey = (v: number) => rgbHex(v, v, v);
/** 8-bit level of a percentage of full white. */
export const percentLevel = (percent: number) => Math.round((255 * percent) / 100);

const BLACK = "#000000";
const WHITE = "#FFFFFF";

/** Colour bars, left to right: white, yellow, cyan, green, magenta, red, blue, black. */
export const BAR_COLORS = [WHITE, "#FFFF00", "#00FFFF", "#00FF00", "#FF00FF", "#FF0000", "#0000FF", BLACK] as const;
export const GREY_STEPS = 11;

const FLAT: Partial<Record<PatternId, string>> = {
  white: WHITE,
  red: "#FF0000",
  green: "#00FF00",
  blue: "#0000FF",
  "grey-75": grey(percentLevel(75)),
  "grey-50": grey(percentLevel(50)),
  "grey-25": grey(percentLevel(25)),
  black: BLACK,
};

/** Splits `length` px into `n` whole-pixel parts: part `i` starts at floor(i × length / n). */
const cut = (length: number, n: number, i: number) => Math.floor((i * length) / n);

/** Ramp level at position `i` of `length`: 0 at the first pixel, 255 at the last. */
export function rampLevel(i: number, length: number): number {
  return length <= 1 ? 255 : Math.round((255 * i) / (length - 1));
}

function ramp(width: number, height: number, horizontal: boolean): PatternRect[] {
  const length = horizontal ? width : height;
  const out: PatternRect[] = [];
  let start = 0;
  for (let i = 1; i <= length; i++) {
    if (i < length && rampLevel(i, length) === rampLevel(start, length)) continue;
    const color = grey(rampLevel(start, length));
    out.push(horizontal ? { x: start, y: 0, w: i - start, h: height, color } : { x: 0, y: start, w: width, h: i - start, color });
    start = i;
  }
  return out;
}

function bars(width: number, height: number): PatternRect[] {
  const top = height >= 4 ? Math.round((height * 3) / 4) : height;
  const out: PatternRect[] = [];
  BAR_COLORS.forEach((color, i) => {
    const x0 = cut(width, BAR_COLORS.length, i);
    const x1 = cut(width, BAR_COLORS.length, i + 1);
    if (x1 > x0) out.push({ x: x0, y: 0, w: x1 - x0, h: top, color });
  });
  if (top < height) {
    for (let i = 0; i < GREY_STEPS; i++) {
      const x0 = cut(width, GREY_STEPS, i);
      const x1 = cut(width, GREY_STEPS, i + 1);
      if (x1 > x0) out.push({ x: x0, y: top, w: x1 - x0, h: height - top, color: grey(percentLevel(i * 10)) });
    }
  }
  return out;
}

/** Moving bar width: about 1/48 of the screen, even, at least 2 px (1 px on a 1 px wide screen). */
export function movingBarWidth(width: number): number {
  if (width < 2) return width;
  const w = Math.max(2, Math.round(width / 48));
  return Math.min(width, w - (w % 2));
}

/** Pixels the moving bar advances per content frame: it crosses the screen in about 2 s at `PATTERN_FPS`. */
export function movingBarStep(width: number): number {
  return Math.max(1, Math.round(width / (2 * PATTERN_FPS)));
}

/** The bar's left pixel at a content frame. It wraps at the right edge. */
export function movingBarX(width: number, frame: number): number {
  const f = Math.max(0, Math.floor(frame));
  return (f * movingBarStep(width)) % width;
}

function movingBar(width: number, height: number, frame: number): PatternRect[] {
  const out: PatternRect[] = [{ x: 0, y: 0, w: width, h: height, color: BLACK }];
  const bw = movingBarWidth(width);
  const x = movingBarX(width, frame);
  const first = Math.min(bw, width - x);
  out.push({ x, y: 0, w: first, h: height, color: WHITE });
  if (first < bw) out.push({ x: 0, y: 0, w: bw - first, h: height, color: WHITE });
  return out;
}

/**
 * A ring centred at (`cx`, `cy`) in pixel coordinates (pixel `i` spans i to i+1), outer radius `r`, `thickness`
 * px thick, as one-row spans. A pixel is in the ring when its centre is. Clipped to the screen.
 */
export function ringSpans(cx: number, cy: number, r: number, thickness: number, width: number, height: number, color: string): PatternRect[] {
  const out: PatternRect[] = [];
  if (r <= 0 || thickness <= 0) return out;
  const ri = r - thickness;
  const y0 = Math.max(0, Math.floor(cy - r - 0.5));
  const y1 = Math.min(height - 1, Math.ceil(cy + r - 0.5));
  const push = (a: number, b: number, y: number) => {
    const lo = Math.max(0, a);
    const hi = Math.min(width - 1, b);
    if (hi >= lo) out.push({ x: lo, y, w: hi - lo + 1, h: 1, color });
  };
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    if (Math.abs(dy) > r) continue;
    const xo = Math.sqrt(r * r - dy * dy);
    const left = Math.ceil(cx - xo - 0.5);
    const right = Math.floor(cx + xo - 0.5);
    if (ri > 0 && Math.abs(dy) < ri) {
      const xi = Math.sqrt(ri * ri - dy * dy);
      push(left, Math.ceil(cx - xi - 0.5) - 1, y);
      push(Math.floor(cx + xi - 0.5) + 1, right, y);
    } else {
      push(left, right, y);
    }
  }
  return out;
}

/** Grid cell size: an eighth of the shorter side, at least 8 px. */
export function geometryCell(width: number, height: number): number {
  return Math.max(8, Math.floor(Math.min(width, height) / 8));
}

export const GEOMETRY_COLORS = { grid: grey(percentLevel(50)), lines: WHITE, circles: "#00FFFF" } as const;

function geometry(width: number, height: number): PatternRect[] {
  const out: PatternRect[] = [{ x: 0, y: 0, w: width, h: height, color: BLACK }];
  const cell = geometryCell(width, height);
  for (let x = cell; x < width; x += cell) out.push({ x, y: 0, w: 1, h: height, color: GEOMETRY_COLORS.grid });
  for (let y = cell; y < height; y += cell) out.push({ x: 0, y, w: width, h: 1, color: GEOMETRY_COLORS.grid });
  const short = Math.min(width, height);
  const t = Math.max(1, Math.round(short / 200));
  // Circles: one touching the shorter sides, one in each corner. Round on the wall only if pixels are square.
  out.push(...ringSpans(width / 2, height / 2, short / 2, t, width, height, GEOMETRY_COLORS.circles));
  const rc = short / 8;
  if (rc >= 3) {
    for (const [cx, cy] of [
      [rc, rc],
      [width - rc, rc],
      [rc, height - rc],
      [width - rc, height - rc],
    ]) {
      out.push(...ringSpans(cx, cy, rc, t, width, height, GEOMETRY_COLORS.circles));
    }
  }
  // Centre cross: 1 px on an odd side, 2 px on an even one, so it is symmetric.
  const cw = width % 2 ? 1 : Math.min(2, width);
  const ch = height % 2 ? 1 : Math.min(2, height);
  out.push({ x: Math.floor((width - cw) / 2), y: 0, w: cw, h: height, color: GEOMETRY_COLORS.lines });
  out.push({ x: 0, y: Math.floor((height - ch) / 2), w: width, h: ch, color: GEOMETRY_COLORS.lines });
  // Border on the outermost pixels.
  out.push({ x: 0, y: 0, w: width, h: 1, color: GEOMETRY_COLORS.lines });
  out.push({ x: 0, y: height - 1, w: width, h: 1, color: GEOMETRY_COLORS.lines });
  out.push({ x: 0, y: 0, w: 1, h: height, color: GEOMETRY_COLORS.lines });
  out.push({ x: width - 1, y: 0, w: 1, h: height, color: GEOMETRY_COLORS.lines });
  return out;
}

/**
 * The rectangles of a pattern for a screen `width` × `height` px, painted in order. `frame` is the content frame
 * at `PATTERN_FPS`; only the moving bar uses it.
 */
export function patternRects(id: PatternId, width: number, height: number, frame = 0): PatternRect[] {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw new Error(`A pattern needs a whole pixel size, got ${width} × ${height}.`);
  const flat = FLAT[id];
  if (flat) return [{ x: 0, y: 0, w: width, h: height, color: flat }];
  switch (id) {
    case "bars":
      return bars(width, height);
    case "ramp-h":
      return ramp(width, height, true);
    case "ramp-v":
      return ramp(width, height, false);
    case "moving-bar":
      return movingBar(width, height, frame);
    case "geometry":
      return geometry(width, height);
    default:
      throw new Error(`Unknown pattern ${id as string}.`);
  }
}

/** Paints rectangles into an RGBA buffer, for tests and for exact pixel checks. Unpainted pixels stay black. */
export function rasterize(rects: readonly PatternRect[], width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  for (const r of rects) {
    const n = Number.parseInt(r.color.slice(1), 16);
    const [cr, cg, cb] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    for (let y = Math.max(0, r.y); y < Math.min(height, r.y + r.h); y++) {
      for (let x = Math.max(0, r.x); x < Math.min(width, r.x + r.w); x++) {
        const o = (y * width + x) * 4;
        data[o] = cr;
        data[o + 1] = cg;
        data[o + 2] = cb;
      }
    }
  }
  return data;
}

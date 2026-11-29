import { DomainError } from "../project-ops";

/**
 * Slice detector: finds the screens in a pixel map. A pixel map is an image in one output's pixel space where each
 * screen is a flat-coloured rectangle on a dark background. Every bound returned is an exact integer in that output's
 * space (`output`), top-left origin, width and height in whole pixels. Nothing is rounded, scaled or guessed: a region
 * that isn't clearly one filled rectangle is reported as ambiguous instead of being turned into a screen. Pure.
 */

/** Straight (not premultiplied) RGBA, 4 bytes per pixel, rows top to bottom. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

export interface DetectOptions {
  /** A pixel whose red, green and blue are all at or below this is background. 0–254. */
  readonly backgroundMax: number;
  /** A pixel with less alpha than this is background. 1–255. */
  readonly alphaMin: number;
  /** Colours this close to a screen's colour (largest per-channel difference) count as that colour. 0–64. */
  readonly colorTolerance: number;
  /** A patch narrower or shorter than this, in pixels, is noise, not a screen. ≥ 1. */
  readonly minSide: number;
  /** A patch with fewer pixels than this is noise. ≥ 1. */
  readonly minArea: number;
  /**
   * Share of a rectangle that may be missing (background or noise inside its bounds, such as a dead pixel or a
   * small label) before it stops being a rectangle and becomes ambiguous. 0–0.5.
   */
  readonly maxHoleFraction: number;
}

export const DEFAULT_DETECT_OPTIONS: DetectOptions = {
  backgroundMax: 24,
  alphaMin: 128,
  colorTolerance: 6,
  minSide: 4,
  minArea: 64,
  maxHoleFraction: 0.02,
};

/** Largest image accepted, in pixels (8192 × 4096). */
export const MAX_DETECT_PIXELS = 8192 * 4096;
export const MAX_DETECT_SIDE = 16384;
/** More distinct screen colours than this means the image isn't a flat pixel map. */
export const MAX_SCREEN_COLORS = 1024;
/** More distinct colours of any kind than this means the image isn't a flat pixel map (a photo, a gradient). */
export const MAX_DISTINCT_COLORS = 65536;

export type Side = "top" | "right" | "bottom" | "left";

/** A screen found in the map. Bounds in output space. */
export interface DetectedRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The colour most of its pixels have, "#rrggbb". */
  readonly color: string;
  /** Pixels inside the bounds that aren't its colour (background or noise), ignored because under the limit. */
  readonly holes: number;
  /**
   * Edges where more than half the pixels just outside are noise (blended, anti-aliased or off-colour), not
   * background or another screen. The true edge may then be one or more pixels further out: check these.
   */
  readonly softEdges: readonly Side[];
}

export type AmbiguityReason =
  /** Its bounds hold pixels of another screen: overlapping or L-shaped screens. */
  | "overlap"
  /** Too much of its bounds is missing to be one filled rectangle: an outline, a ring, a diagonal, a shape. */
  | "not-rectangular";

/** A region that might be a screen but isn't clearly one filled rectangle. Never imported. Bounds in output space. */
export interface AmbiguousRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  readonly reason: AmbiguityReason;
  /** Share of the bounds that is this colour, 0–1. */
  readonly fill: number;
  /** For "overlap": the colours of the other screens inside the bounds. */
  readonly others: readonly string[];
}

export interface Detection {
  readonly width: number;
  readonly height: number;
  /** Top to bottom, then left to right. */
  readonly rects: readonly DetectedRect[];
  readonly ambiguous: readonly AmbiguousRegion[];
  /** Non-background pixels that belong to no screen: anti-aliasing, labels, noise. */
  readonly ignoredPixels: number;
}

function requireOptions(o: DetectOptions) {
  const whole = (v: number, min: number, max: number, what: string) => {
    if (!Number.isSafeInteger(v) || v < min || v > max) throw new DomainError(`${what} must be a whole number from ${min} to ${max}.`);
  };
  whole(o.backgroundMax, 0, 254, "Background level");
  whole(o.alphaMin, 1, 255, "Alpha level");
  whole(o.colorTolerance, 0, 64, "Colour tolerance");
  whole(o.minSide, 1, MAX_DETECT_SIDE, "Smallest side");
  whole(o.minArea, 1, MAX_DETECT_PIXELS, "Smallest area");
  if (!Number.isFinite(o.maxHoleFraction) || o.maxHoleFraction < 0 || o.maxHoleFraction > 0.5) throw new DomainError("Hole limit must be from 0 to 0.5.");
}

function requireImage(image: RgbaImage) {
  const { width, height, data } = image;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw new DomainError("The image has no pixels.");
  if (width > MAX_DETECT_SIDE || height > MAX_DETECT_SIDE) throw new DomainError(`The image is ${width}×${height}. The largest side read is ${MAX_DETECT_SIDE} px.`);
  if (width * height > MAX_DETECT_PIXELS) throw new DomainError(`The image is ${width}×${height}. The largest image read is ${MAX_DETECT_PIXELS.toLocaleString("en-US")} pixels.`);
  if (data.length !== width * height * 4) throw new DomainError(`The image data has ${data.length} bytes, expected ${width * height * 4} for ${width}×${height} RGBA.`);
}

const hex = (rgb: number) => `#${rgb.toString(16).padStart(6, "0")}`;
const dist = (a: number, b: number) =>
  Math.max(Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)), Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)), Math.abs((a & 255) - (b & 255)));

const BACKGROUND = -1;

/** Finds the screens in a pixel map. Same image and options give the same result. */
export function detectSlices(image: RgbaImage, options: Partial<DetectOptions> = {}): Detection {
  const o: DetectOptions = { ...DEFAULT_DETECT_OPTIONS, ...options };
  requireOptions(o);
  requireImage(image);
  const { width: W, height: H, data } = image;
  const N = W * H;

  // 1. Each pixel: background, or a packed 0xRRGGBB colour. Count the colours.
  const rgb = new Int32Array(N);
  const counts = new Map<number, number>();
  for (let i = 0; i < N; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
    if (a < o.alphaMin || (r <= o.backgroundMax && g <= o.backgroundMax && b <= o.backgroundMax)) {
      rgb[i] = BACKGROUND;
      continue;
    }
    const c = (r << 16) | (g << 8) | b;
    rgb[i] = c;
    counts.set(c, (counts.get(c) ?? 0) + 1);
    if (counts.size > MAX_DISTINCT_COLORS) throw new DomainError(`More than ${MAX_DISTINCT_COLORS.toLocaleString("en-US")} colours: this looks like a photo or a gradient, not a pixel map of flat screens.`);
  }

  // 2. Colour groups: most frequent colour first, each colour joins the nearest earlier group whose first colour is
  //    within tolerance (so a group never drifts), else starts its own. Looked up in a grid of tolerance-sized cells.
  const byCount = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const keys: number[] = [];
  const totals: number[] = [];
  const cell = o.colorTolerance + 1;
  const cellOf = (r: number, g: number, b: number) => (Math.floor(r / cell) * 256 + Math.floor(g / cell)) * 256 + Math.floor(b / cell);
  const grid = new Map<number, number[]>();
  const keyOf = new Map<number, number>();
  for (const [c, n] of byCount) {
    const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
    let best = -1, bestD = o.colorTolerance + 1;
    if (o.colorTolerance > 0) {
      for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
        const list = grid.get(cellOf(r + dr * cell, g + dg * cell, b + db * cell));
        if (!list) continue;
        for (const k of list) {
          const d = dist(keys[k], c);
          if (d < bestD || (d === bestD && k < best)) { best = k; bestD = d; }
        }
      }
    }
    if (best === -1) {
      best = keys.length;
      keys.push(c);
      totals.push(0);
      const at = cellOf(r, g, b);
      const list = grid.get(at);
      if (list) list.push(best);
      else grid.set(at, [best]);
    }
    totals[best] += n;
    keyOf.set(c, best);
  }
  const frequent = totals.filter((n) => n >= o.minArea).length;
  if (frequent > MAX_SCREEN_COLORS) throw new DomainError(`More than ${MAX_SCREEN_COLORS} distinct screen colours: this doesn't look like a pixel map.`);
  const label = new Int32Array(N);
  for (let i = 0; i < N; i++) label[i] = rgb[i] === BACKGROUND ? BACKGROUND : keyOf.get(rgb[i])!;

  // 3. Connected patches of one screen colour (4-connected).
  const comp = new Int32Array(N).fill(-1);
  const stack = new Int32Array(N);
  interface Patch { key: number; x0: number; y0: number; x1: number; y1: number; count: number; interior: number; big: boolean }
  const patches: Patch[] = [];
  for (let s = 0; s < N; s++) {
    if (label[s] < 0 || comp[s] !== -1) continue;
    const key = label[s];
    const id = patches.length;
    const p: Patch = { key, x0: W, y0: H, x1: -1, y1: -1, count: 0, interior: 0, big: false };
    let top = 0;
    stack[top++] = s;
    comp[s] = id;
    while (top > 0) {
      const i = stack[--top];
      const x = i % W, y = (i - x) / W;
      p.count++;
      if (x > 0 && x < W - 1 && y > 0 && y < H - 1 && label[i - 1] === key && label[i + 1] === key && label[i - W] === key && label[i + W] === key) p.interior++;
      if (x < p.x0) p.x0 = x;
      if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y;
      if (y > p.y1) p.y1 = y;
      if (x > 0 && comp[i - 1] === -1 && label[i - 1] === key) { comp[i - 1] = id; stack[top++] = i - 1; }
      if (x < W - 1 && comp[i + 1] === -1 && label[i + 1] === key) { comp[i + 1] = id; stack[top++] = i + 1; }
      if (y > 0 && comp[i - W] === -1 && label[i - W] === key) { comp[i - W] = id; stack[top++] = i - W; }
      if (y < H - 1 && comp[i + W] === -1 && label[i + W] === key) { comp[i + W] = id; stack[top++] = i + W; }
    }
    const w = p.x1 - p.x0 + 1, h = p.y1 - p.y0 + 1;
    // A patch at most 2 px thick everywhere (a seam, a blended fringe, a thin outline) has no interior pixel: noise.
    p.big = p.count >= o.minArea && w >= o.minSide && h >= o.minSide && p.interior > 0;
    patches.push(p);
  }

  // 3b. A label: a big patch whose bounds are ringed entirely by one other big patch, and small enough to be a hole
  //     of it. It belongs to that screen (counted as holes), not a screen of its own.
  const enclosedBy = (p: Patch): number | null => {
    if (p.x0 === 0 || p.y0 === 0 || p.x1 === W - 1 || p.y1 === H - 1) return null;
    let outer: number | null = null;
    const check = (i: number) => {
      const c = comp[i];
      if (c < 0 || !patches[c].big) return rgb[i] !== BACKGROUND; // noise next to a label is fine, background isn't
      if (outer === null) outer = c;
      return c === outer;
    };
    for (let x = p.x0 - 1; x <= p.x1 + 1; x++) if (!check((p.y0 - 1) * W + x) || !check((p.y1 + 1) * W + x)) return null;
    for (let y = p.y0; y <= p.y1; y++) if (!check(y * W + p.x0 - 1) || !check(y * W + p.x1 + 1)) return null;
    return outer;
  };
  const labels = patches.flatMap((p, id) => {
    if (!p.big) return [];
    const outer = enclosedBy(p);
    if (outer === null) return [];
    const o2 = patches[outer];
    const outerArea = (o2.x1 - o2.x0 + 1) * (o2.y1 - o2.y0 + 1);
    return (p.x1 - p.x0 + 1) * (p.y1 - p.y0 + 1) <= o.maxHoleFraction * outerArea ? [id] : [];
  });
  for (const id of labels) patches[id].big = false;

  // 4. Each big patch is a rectangle, or ambiguous.
  const isScreenPixel = (i: number) => comp[i] >= 0 && patches[comp[i]].big;
  const isNoisePixel = (i: number) => rgb[i] !== BACKGROUND && !isScreenPixel(i);
  const rects: DetectedRect[] = [];
  const ambiguous: AmbiguousRegion[] = [];
  patches.forEach((p, id) => {
    if (!p.big) return;
    const w = p.x1 - p.x0 + 1, h = p.y1 - p.y0 + 1, area = w * h;
    const color = hex(keys[p.key]);
    let holes = 0;
    const others = new Set<number>();
    for (let y = p.y0; y <= p.y1; y++) {
      for (let x = p.x0; x <= p.x1; x++) {
        const i = y * W + x;
        if (comp[i] === id) continue;
        if (isScreenPixel(i)) others.add(patches[comp[i]].key);
        else holes++;
      }
    }
    const fill = p.count / area;
    if (others.size > 0) {
      ambiguous.push({ x: p.x0, y: p.y0, width: w, height: h, color, reason: "overlap", fill, others: [...others].sort((a, b) => a - b).map((k) => hex(keys[k])) });
      return;
    }
    if (holes > o.maxHoleFraction * area) {
      ambiguous.push({ x: p.x0, y: p.y0, width: w, height: h, color, reason: "not-rectangular", fill, others: [] });
      return;
    }
    // Soft edges: the line of pixels just outside each side.
    const soft: Side[] = [];
    const edge = (side: Side, n: number, at: (k: number) => number | null) => {
      let noisy = 0;
      for (let k = 0; k < n; k++) {
        const i = at(k);
        if (i !== null && isNoisePixel(i)) noisy++;
      }
      if (noisy * 2 > n) soft.push(side);
    };
    edge("top", w, (k) => (p.y0 > 0 ? (p.y0 - 1) * W + p.x0 + k : null));
    edge("right", h, (k) => (p.x1 < W - 1 ? (p.y0 + k) * W + p.x1 + 1 : null));
    edge("bottom", w, (k) => (p.y1 < H - 1 ? (p.y1 + 1) * W + p.x0 + k : null));
    edge("left", h, (k) => (p.x0 > 0 ? (p.y0 + k) * W + p.x0 - 1 : null));
    rects.push({ x: p.x0, y: p.y0, width: w, height: h, color, holes, softEdges: soft });
  });

  let ignoredPixels = 0;
  for (let i = 0; i < N; i++) if (isNoisePixel(i)) ignoredPixels++;

  const order = <T extends { x: number; y: number }>(a: T, b: T) => a.y - b.y || a.x - b.x;
  return { width: W, height: H, rects: rects.sort(order), ambiguous: ambiguous.sort(order), ignoredPixels };
}

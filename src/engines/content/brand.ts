/**
 * The brand kit: a client's name, two colours and a logo, put on the test card and on Wall Build. Pure: no
 * DOM, storage or clock. Saved in the project as `modules["brand"]`, version 1.
 *
 * The logo is stored inside the kit as a PNG data URL, already resized at import so its longer side is at most
 * `MAX_LOGO_SIDE` px and the URL at most `MAX_LOGO_CHARS` characters. It travels with the project file, the
 * output window's settings and undo like any other value. No project-wide media store is involved.
 */

export const BRAND_MODULE_ID = "brand";
export const BRAND_DATA_VERSION = 1;

export const MAX_BRAND_NAME = 60;
/** Longer side of a stored logo, in logo pixels. Enough for the centre of a 4K wall. */
export const MAX_LOGO_SIDE = 1024;
/** About 660 KB of PNG: with the rest of the kit it stays under the output window's 1 MiB settings limit. */
export const MAX_LOGO_CHARS = 900_000;

const HEX = /^#[0-9A-F]{6}$/;
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

export interface BrandLogo {
  /** `data:image/png;base64,…` */
  readonly src: string;
  /** The PNG's own size in pixels. Its aspect ratio is never changed. */
  readonly width: number;
  readonly height: number;
}

export interface BrandKit {
  readonly name: string;
  /** `#RRGGBB`, upper case. */
  readonly primary: string;
  /** `#RRGGBB`, upper case. */
  readonly accent: string;
  readonly logo: BrandLogo | null;
}

export const DEFAULT_BRAND: BrandKit = { name: "", primary: "#1F3A93", accent: "#FFB400", logo: null };

/** A brand is applied only once it has a logo: colours alone don't make a branded card. */
export function isBranded(kit: BrandKit | null | undefined): kit is BrandKit & { readonly logo: BrandLogo } {
  return Boolean(kit?.logo);
}

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toUpperCase();
  const full = /^#?[0-9A-F]{3}$/.test(v) ? `#${v.replace("#", "").split("").map((c) => c + c).join("")}` : v.startsWith("#") ? v : `#${v}`;
  return HEX.test(full) ? full : null;
}

const isSide = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= MAX_LOGO_SIDE;

export function parseBrandLogo(value: unknown): BrandLogo | null {
  if (typeof value !== "object" || value === null) return null;
  const { src, width, height } = value as Record<string, unknown>;
  if (typeof src !== "string" || src.length > MAX_LOGO_CHARS || !PNG_DATA_URL.test(src)) return null;
  if (!isSide(width) || !isSide(height)) return null;
  return { src, width, height };
}

/** Collapses whitespace and cuts at `MAX_BRAND_NAME` characters. */
export function normalizeBrandName(value: unknown): string {
  if (typeof value !== "string") return "";
  return [...value.replace(/\s+/g, " ").trim()].slice(0, MAX_BRAND_NAME).join("");
}

/**
 * Reads saved brand data. Anything it can't read falls back field by field to the defaults; a logo that fails
 * any check is dropped whole. Returns null for a version it doesn't know, so a newer file isn't overwritten
 * with defaults by mistake.
 */
export function parseBrandKit(data: unknown, version: number): BrandKit | null {
  if (version !== BRAND_DATA_VERSION) return null;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  return {
    name: normalizeBrandName(o.name),
    primary: normalizeHex(o.primary) ?? DEFAULT_BRAND.primary,
    accent: normalizeHex(o.accent) ?? DEFAULT_BRAND.accent,
    logo: o.logo === null || o.logo === undefined ? null : parseBrandLogo(o.logo),
  };
}

/** Applies a change, keeping the current value for anything invalid. `logo: null` removes the logo. */
export function applyBrand(current: BrandKit, change: Partial<Record<keyof BrandKit, unknown>>): BrandKit {
  const logo = change.logo === undefined ? current.logo : change.logo === null ? null : parseBrandLogo(change.logo) ?? current.logo;
  return {
    name: change.name === undefined ? current.name : normalizeBrandName(change.name),
    primary: (change.primary !== undefined && normalizeHex(change.primary)) || current.primary,
    accent: (change.accent !== undefined && normalizeHex(change.accent)) || current.accent,
    logo,
  };
}

export function sameBrand(a: BrandKit | null, b: BrandKit | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.name === b.name && a.primary === b.primary && a.accent === b.accent && a.logo?.src === b.logo?.src && a.logo?.width === b.logo?.width && a.logo?.height === b.logo?.height;
}

/**
 * The size a picked image is stored at: its own size, or scaled down so the longer side is `MAX_LOGO_SIDE`.
 * Never scaled up.
 */
export function storedLogoSize(width: number, height: number): { width: number; height: number } | null {
  if (!(width >= 1) || !(height >= 1) || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const k = Math.min(1, MAX_LOGO_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

// ── Colour helpers ──────────────────────────────────────────────────────────

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = channels(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function brandContrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `hex` mixed toward black (negative `percent`) or white (positive), in whole 8-bit steps. */
export function brandShade(hex: string, percent: number): string {
  const target = percent < 0 ? 0 : 255;
  const mix = (v: number) => Math.round(v + ((target - v) * Math.abs(percent)) / 100);
  return `#${channels(hex).map((v) => mix(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

// ── Layout ──────────────────────────────────────────────────────────────────

export interface BrandBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The logo, centred in `area`, whole pixels, aspect kept: `heightShare` of the area's shorter side, at most
 * `widthShare` of its width and `heightShare`… of its height. A logo never drops below `minHeight` px tall
 * while the area can hold it, so it still reads on a small screen. Null when the area is too small.
 */
export function fitLogo(area: BrandBox, aspect: number, rule: { readonly heightShare: number; readonly widthShare: number; readonly minHeight: number }): BrandBox | null {
  if (!(aspect > 0) || area.width < 1 || area.height < 1) return null;
  const maxW = Math.floor(area.width * rule.widthShare);
  const maxH = Math.floor(area.height * 0.8);
  let h = Math.max(Math.round(Math.min(area.width, area.height) * rule.heightShare), Math.min(rule.minHeight, maxH));
  h = Math.min(h, maxH);
  let w = Math.round(h * aspect);
  if (w > maxW) {
    w = maxW;
    h = Math.round(w / aspect);
  }
  if (w < 8 || h < 4) return null;
  return { x: area.x + Math.floor((area.width - w) / 2), y: area.y + Math.floor((area.height - h) / 2), width: w, height: h };
}

/** Test card logo rule: as large as the Playground logo, and at least 24 px tall when the screen allows. */
export const CARD_LOGO = { heightShare: 0.18, widthShare: 0.5, minHeight: 24 } as const;
/** Wall Build finale: the logo fills more of the finished wall. */
export const FINALE_LOGO = { heightShare: 0.34, widthShare: 0.7, minHeight: 16 } as const;

/** The plate behind a logo: `pad` of the logo height on each side, and a strip of the accent along its foot. */
export interface BrandPlate {
  readonly plate: BrandBox;
  readonly band: BrandBox;
  readonly logo: BrandBox;
}

export function brandPlate(logo: BrandBox, bounds: BrandBox, pad = 0.25): BrandPlate {
  const p = Math.max(2, Math.round(logo.height * pad));
  const x0 = Math.max(bounds.x, logo.x - p);
  const y0 = Math.max(bounds.y, logo.y - p);
  const x1 = Math.min(bounds.x + bounds.width, logo.x + logo.width + p);
  const y1 = Math.min(bounds.y + bounds.height, logo.y + logo.height + p);
  const plate = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  const bandH = Math.max(1, Math.min(Math.round(logo.height / 12), y1 - (logo.y + logo.height)));
  return { plate, band: { x: x0, y: y1 - bandH, width: x1 - x0, height: bandH }, logo };
}

// ── Wall Build finale ───────────────────────────────────────────────────────

/** How long the logo takes to appear on a finished wall, in Wall Build ticks (600 a second): 0.6 s. */
export const FINALE_TICKS = 360;

/** What the finale needs from the brand: its colours and the logo's aspect ratio. */
export interface FinaleBrand {
  readonly primary: string;
  readonly accent: string;
  /** Logo width divided by height. */
  readonly aspect: number;
}

/** What the finale needs from a planned wall, in master pixels and ticks. */
export interface FinaleScreen {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The tick its last worker has left: the finale starts here. */
  readonly leaves: number;
}

export type FinaleOp =
  | { readonly kind: "fill"; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly color: string }
  /** The logo at `x`, `y`, `w` × `h`, showing only its left `visible` columns. */
  | { readonly kind: "image"; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly visible: number };

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/**
 * The client's logo on each finished wall: a plate of the primary colour opens from the centre with an accent
 * strip at its foot, then the logo wipes in from the left. Whole pixels, no transparency, a pure function of the
 * tick: the same frame in the Live preview and in the MP4. Nothing before a wall's workers have left.
 */
export function finaleOps(screens: readonly FinaleScreen[], tick: number, brand: FinaleBrand): FinaleOp[] {
  const ops: FinaleOp[] = [];
  for (const s of screens) {
    if (tick < s.leaves) continue;
    const area = { x: s.x, y: s.y, width: s.width, height: s.height };
    const logo = fitLogo(area, brand.aspect, FINALE_LOGO);
    if (!logo) continue;
    const { plate, band } = brandPlate(logo, area);
    const p = clamp01((tick - s.leaves) / FINALE_TICKS);
    const open = ease(clamp01(p * 2));
    const wipe = ease(clamp01(p * 2 - 1));
    const w = Math.max(1, Math.round(plate.width * open));
    const x = plate.x + Math.floor((plate.width - w) / 2);
    ops.push({ kind: "fill", x, y: plate.y, w, h: plate.height, color: brand.primary });
    ops.push({ kind: "fill", x, y: band.y, w, h: band.height, color: brand.accent });
    const visible = Math.round(logo.width * wipe);
    if (visible > 0) ops.push({ kind: "image", x: logo.x, y: logo.y, w: logo.width, h: logo.height, visible });
  }
  return ops;
}

// ── Test card logo ──────────────────────────────────────────────────────────

/**
 * The brand logo on a test card `width` × `height` px: centred on the largest screen (clipped to the card), so it
 * is on a screen and never in a gap between walls, on a plate of the primary colour with an accent strip.
 * `box` is absent when no screen can hold it. Same rule as the Live preview's test card.
 */
export function brandCardLogo(width: number, height: number, screens: readonly BrandBox[], brand: BrandKit & { readonly logo: BrandLogo }): { aspect: number; box?: BrandBox; plate: { fill: string; band: string } } {
  const aspect = brand.logo.width / brand.logo.height;
  const clip = (r: BrandBox) => {
    const x = Math.max(0, r.x);
    const y = Math.max(0, r.y);
    return { x, y, width: Math.min(width, r.x + r.width) - x, height: Math.min(height, r.y + r.height) - y };
  };
  const largest = screens.map(clip).filter((r) => r.width > 0 && r.height > 0).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const box = largest ? fitLogo(largest, aspect, CARD_LOGO) : null;
  return { aspect, ...(box ? { box } : {}), plate: { fill: brand.primary, band: brand.accent } };
}

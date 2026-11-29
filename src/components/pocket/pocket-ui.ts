/**
 * Pixel Pocket's interface rules: theme choice, the guided steps and the LED-light glow colours. Pure, so the shell
 * and the tests share it.
 */

export type ThemePref = "dark" | "light" | "system";
export const THEME_PREFS: readonly ThemePref[] = ["dark", "light", "system"];
export const DEFAULT_THEME: ThemePref = "dark";

export function parseThemePref(raw: unknown): ThemePref {
  return typeof raw === "string" && (THEME_PREFS as readonly string[]).includes(raw) ? (raw as ThemePref) : DEFAULT_THEME;
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): "dark" | "light" {
  return pref === "system" ? (systemDark ? "dark" : "light") : pref;
}

export type StepId = "drawing" | "setup" | "review" | "cards";

export interface PocketStep {
  readonly id: StepId;
  /** Two-line headline: the second line is shown grey. */
  readonly title: readonly [string, string];
  readonly label: string;
}

export const POCKET_STEPS: readonly PocketStep[] = [
  { id: "drawing", title: ["Import", "Drawing"], label: "Drawing" },
  { id: "setup", title: ["LED", "Setup"], label: "LED setup" },
  { id: "review", title: ["Review", "Screens"], label: "Review" },
  { id: "cards", title: ["Test", "Ready"], label: "Test cards" },
];

export function stepIndex(id: StepId): number {
  return POCKET_STEPS.findIndex((s) => s.id === id);
}

/** Which steps can be opened: setup needs nothing, review needs a valid plan, test cards a built project. */
export function stepOpen(id: StepId, state: { readonly planOk: boolean; readonly built: boolean }): boolean {
  if (id === "drawing" || id === "setup") return true;
  if (id === "review") return state.planOk;
  return state.built;
}

export const DEFAULT_ACCENT = "#3EC1E3";

/** `#RRGGBB` or `#RGB` to 0–255 channels, or null. */
export function parseHex(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

function toHex({ r, g, b }: { r: number; g: number; b: number }): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** Turns a colour round the hue wheel by `degrees`, keeping its saturation and lightness. */
export function rotateHue(hex: string, degrees: number): string {
  const c = parseHex(hex);
  if (!c) return hex;
  const [r, g, b] = [c.r / 255, c.g / 255, c.b / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (((h * 60 + degrees) % 360) + 360) % 360;
  const k = (1 - Math.abs(2 * l - 1)) * s;
  const x = k * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - k / 2;
  const [r1, g1, b1] = h < 60 ? [k, x, 0] : h < 120 ? [x, k, 0] : h < 180 ? [0, k, x] : h < 240 ? [0, x, k] : h < 300 ? [x, 0, k] : [k, 0, x];
  return toHex({ r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 });
}

/** The three glow colours behind each screen: the accent and two neighbours on the wheel. A brand colour tints it. */
export function glowColors(accent: string): readonly [string, string, string] {
  const base = parseHex(accent) ? toHex(parseHex(accent)!) : DEFAULT_ACCENT;
  return [base, rotateHue(base, 48), rotateHue(base, -64)];
}

/** "12 × 6 cabinets · 3.0 × 1.5 m": short sizes for cards. */
export function metres(um: number): string {
  const m = um / 1_000_000;
  return `${m.toFixed(m < 10 ? 2 : 1).replace(/\.?0+$/, "")} m`;
}

/**
 * Where the Pocket root sits while the on-screen keyboard is open. iOS keeps the layout viewport full height and pans
 * the visual viewport over it, so a `position: fixed` root slides up under the status bar. Pinning the root to the
 * visual viewport keeps the header on screen and lets the root scroll the field into view instead.
 *
 * `keyboard` is true when the visible area has lost more than a quarter of the layout height: the keyboard, not the
 * browser's own bars, is taking the space.
 */
export function visualViewportBox(vv: { readonly height: number; readonly offsetTop: number }, layoutHeight: number): { top: number; height: number; keyboard: boolean } {
  const height = Math.max(0, Math.min(vv.height, layoutHeight));
  const top = Math.max(0, Math.min(vv.offsetTop, layoutHeight - height));
  return { top, height, keyboard: layoutHeight > 0 && height < layoutHeight * 0.75 };
}

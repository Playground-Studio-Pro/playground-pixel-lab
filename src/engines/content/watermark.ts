/**
 * The free tier's "Pixel Pocket" mark on exported PNG and MP4. Pure layout: where the mark goes, in whole pixels
 * of the image it is drawn on. Drawing it is `modules/content/watermark-draw.ts`.
 *
 * The mark sits in the bottom-right corner of the largest screen in the image (between equal screens, the
 * rightmost), never in a black gap between walls, small enough to leave the test card readable: its text is about 3.5% of that screen's shorter side,
 * between 10 and 40 px tall.
 */

export const WATERMARK_TEXT = "Pixel Pocket";

export interface WatermarkRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WatermarkLayout {
  /** The plate behind the text, inside the screen. */
  readonly plate: WatermarkRect;
  /** Text size in px. */
  readonly size: number;
  /** Where the text starts and its baseline. */
  readonly textX: number;
  readonly baseline: number;
}

export const WATERMARK_TEXT_SHARE = 0.035;
export const WATERMARK_MIN_SIZE = 10;
export const WATERMARK_MAX_SIZE = 40;

/** Width of the text in units of its size, close to a medium sans face: measured text replaces it when drawing. */
export const WATERMARK_TEXT_EM = 6.2;

/**
 * Where the mark goes on the screens `rects` (in the image's own pixels, clipped to `width` × `height`).
 * `textWidth` is the measured width of the text at `size`, or the estimate. Null when no screen can hold it.
 */
export function watermarkLayout(width: number, height: number, rects: readonly WatermarkRect[], textWidth?: (size: number) => number): WatermarkLayout | null {
  const clipped = rects
    .map((r) => {
      const x = Math.max(0, r.x);
      const y = Math.max(0, r.y);
      return { x, y, width: Math.min(width, r.x + r.width) - x, height: Math.min(height, r.y + r.height) - y };
    })
    .filter((r) => r.width > 0 && r.height > 0);
  // Largest screen; between equal ones, the one furthest right then lowest, so the mark sits at the wall's outer corner.
  const later = (a: WatermarkRect, b: WatermarkRect) => b.x + b.width > a.x + a.width || (b.x + b.width === a.x + a.width && b.y + b.height > a.y + a.height);
  const screen = (clipped.length ? clipped : [{ x: 0, y: 0, width, height }]).reduce((a, b) => {
    const [sa, sb] = [a.width * a.height, b.width * b.height];
    return sb > sa || (sb === sa && later(a, b)) ? b : a;
  });
  const short = Math.min(screen.width, screen.height);
  const size = Math.min(WATERMARK_MAX_SIZE, Math.max(WATERMARK_MIN_SIZE, Math.round(short * WATERMARK_TEXT_SHARE)));
  const tw = Math.ceil(textWidth ? textWidth(size) : size * WATERMARK_TEXT_EM);
  const padX = Math.round(size * 0.6);
  const padY = Math.round(size * 0.35);
  const margin = Math.round(size * 0.8);
  const plateW = tw + 2 * padX;
  const plateH = size + 2 * padY;
  if (plateW + margin > screen.width || plateH + margin > screen.height) return null;
  const plate = { x: screen.x + screen.width - margin - plateW, y: screen.y + screen.height - margin - plateH, width: plateW, height: plateH };
  return { plate, size, textX: plate.x + padX, baseline: plate.y + padY + Math.round(size * 0.8) };
}

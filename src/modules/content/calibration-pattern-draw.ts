import { patternRects, type PatternId } from "@/engines/content/calibration-patterns";

/**
 * Draws a calibration pattern (`engines/content/calibration-patterns`) on every screen of a card: each screen gets
 * the pattern at its own pixel size, at its own place, and pixels no screen covers stay black. At scale 1 every
 * rectangle lands on whole pixels, as the engine made it. At other scales, for previews, edges snap to device
 * pixels and nothing gets thinner than one.
 */

export interface PatternScreen {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function drawPattern(ctx: CanvasRenderingContext2D, width: number, height: number, screens: readonly PatternScreen[], id: PatternId, frame: number, scale = 1): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, Math.ceil(width * scale), Math.ceil(height * scale));
  for (const s of screens) {
    if (s.width < 1 || s.height < 1) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(Math.round(s.x * scale), Math.round(s.y * scale), Math.round((s.x + s.width) * scale) - Math.round(s.x * scale), Math.round((s.y + s.height) * scale) - Math.round(s.y * scale));
    ctx.clip();
    for (const r of patternRects(id, s.width, s.height, frame)) {
      const x0 = Math.round((s.x + r.x) * scale);
      const y0 = Math.round((s.y + r.y) * scale);
      ctx.fillStyle = r.color;
      ctx.fillRect(x0, y0, Math.max(1, Math.round((s.x + r.x + r.w) * scale) - x0), Math.max(1, Math.round((s.y + r.y + r.h) * scale) - y0));
    }
    ctx.restore();
  }
  ctx.restore();
}

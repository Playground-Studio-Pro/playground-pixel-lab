import { WATERMARK_TEXT, watermarkLayout, type WatermarkRect } from "@/engines/content/watermark";
import type { FrameSource } from "@/preview/contract";

/**
 * Draws the free tier's "Pixel Pocket" mark (`engines/content/watermark`) on an image at scale 1: white text on a
 * dark, half-clear plate in the bottom-right corner of the largest screen. Drawn after the content, on exports
 * only; the on-device preview stays clean.
 */

const FONT = "600 {size}px ui-sans-serif, -apple-system, 'Helvetica Neue', Arial, sans-serif";

export function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number, screens: readonly WatermarkRect[]): boolean {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const font = (size: number) => FONT.replace("{size}", String(size));
  const layout = watermarkLayout(width, height, screens, (size) => {
    ctx.font = font(size);
    return ctx.measureText(WATERMARK_TEXT).width;
  });
  if (layout) {
    const { plate } = layout;
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = "#000000";
    ctx.fillRect(plate.x, plate.y, plate.width, plate.height);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = "#FFFFFF";
    ctx.font = font(layout.size);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(WATERMARK_TEXT, layout.textX, layout.baseline);
  }
  ctx.restore();
  return layout !== null;
}

/** A source with the mark drawn over every frame, at the screens given in the source's own pixels. Scale 1 only. */
export function watermarkedSource(source: FrameSource, screens: readonly WatermarkRect[]): FrameSource {
  return {
    id: `${source.id}+watermark`,
    name: source.name,
    draw(ctx, input, options) {
      source.draw(ctx, input, options);
      drawWatermark(ctx, input.width, input.height, screens);
    },
    ...(source.subscribe ? { subscribe: source.subscribe.bind(source) } : {}),
  };
}

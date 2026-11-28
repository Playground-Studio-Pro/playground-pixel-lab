import type { LogoRaster } from "@/components/shell/calibration/draw";
import { storedLogoSize, MAX_LOGO_CHARS, type BrandLogo } from "@/engines/content/brand";
import { createLogoRaster } from "@/modules/output/logo-raster";

/**
 * The brand logo, decoded once per picture and resized in JavaScript (`createLogoRaster`), so the same frame
 * has the same logo bytes in the Live preview and in the MP4. Exports must `await prepareBrandLogo` first: a
 * frame drawn before the picture decodes has no logo.
 */
const rasters = new Map<string, LogoRaster>();
const pending = new Map<string, Promise<boolean>>();
const listeners = new Set<() => void>();

/** Called once a logo decodes, so a Live preview can redraw. */
export function onBrandLogoReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function prepareBrandLogo(logo: BrandLogo | null): Promise<boolean> {
  if (!logo) return Promise.resolve(false);
  if (rasters.has(logo.src)) return Promise.resolve(true);
  if (typeof document === "undefined") return Promise.resolve(false);
  const known = pending.get(logo.src);
  if (known) return known;
  const loading = new Promise<boolean>((resolve) => {
    const img = new Image();
    img.onload = () => {
      // One picture at a time: a project has one brand.
      rasters.clear();
      rasters.set(logo.src, createLogoRaster(img));
      pending.delete(logo.src);
      listeners.forEach((l) => l());
      resolve(true);
    };
    img.onerror = () => {
      pending.delete(logo.src);
      resolve(false);
    };
    img.src = logo.src;
  });
  pending.set(logo.src, loading);
  return loading;
}

/** The decoded logo, or null while it loads (loading starts here). */
export function brandLogoRaster(logo: BrandLogo | null): LogoRaster | null {
  if (!logo) return null;
  const hit = rasters.get(logo.src);
  if (hit) return hit;
  void prepareBrandLogo(logo);
  return null;
}

export class BrandLogoError extends Error {}

/**
 * A picked image file as a stored logo: decoded, scaled down so its longer side is at most 1024 px, and
 * written as PNG with its transparency. SVG, PNG, JPEG and WebP are accepted. Throws `BrandLogoError`.
 */
export async function logoFromFile(file: Blob): Promise<BrandLogo> {
  if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) throw new BrandLogoError("Use a PNG, JPEG, WebP or SVG image.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new BrandLogoError("This image can't be read."));
      i.src = url;
    });
    const size = storedLogoSize(img.naturalWidth || img.width, img.naturalHeight || img.height);
    if (!size) throw new BrandLogoError("This image has no size. An SVG needs a width and height.");
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, size.width, size.height);
    const src = canvas.toDataURL("image/png");
    if (src.length > MAX_LOGO_CHARS) throw new BrandLogoError("This logo is too detailed to store. Use a simpler or smaller image.");
    return { src, ...size };
  } finally {
    URL.revokeObjectURL(url);
  }
}

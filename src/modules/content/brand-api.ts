"use client";

import { useBrand } from "./brand-store";
import type { BrandKit } from "@/engines/content/brand";

/**
 * The brand kit API for the pro app's Content studio and for Pocket. Read with `useBrandKit()` in React or
 * `getBrandKit()` elsewhere; change with `updateBrandKit`. In the editor, changes are saved in the project
 * (`brand-saved.ts`); with no project open they stay in memory. `logoFromFile` turns a picked image into a
 * stored logo.
 */
export { isBranded, DEFAULT_BRAND, type BrandKit, type BrandLogo } from "@/engines/content/brand";
export { logoFromFile, BrandLogoError } from "./brand-logo";

export function useBrandKit(): BrandKit {
  return useBrand((s) => s.kit);
}

export function getBrandKit(): BrandKit {
  return useBrand.getState().kit;
}

export function updateBrandKit(change: Partial<BrandKit>): void {
  useBrand.getState().update(change);
}

export function subscribeBrandKit(listener: (kit: BrandKit) => void): () => void {
  return useBrand.subscribe((s, p) => s.kit !== p.kit && listener(s.kit));
}

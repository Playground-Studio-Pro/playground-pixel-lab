"use client";

import { create } from "zustand";
import { applyBrand, DEFAULT_BRAND, type BrandKit } from "@/engines/content/brand";

/**
 * The open project's brand kit. `brand-saved.ts` keeps it in step with `modules["brand"]`, where it's saved and
 * undone. Sources read it with `getState()`; this store never imports the project store, so the output window
 * and Pocket can use it on their own.
 */
export interface BrandState {
  readonly kit: BrandKit;
  /** Invalid values are ignored. `logo: null` removes the logo. */
  update(change: Partial<BrandKit>): void;
  /** Replaces the whole kit, for loading. */
  load(kit: BrandKit): void;
}

export const useBrand = create<BrandState>((set) => ({
  kit: DEFAULT_BRAND,
  update: (change) => set((s) => ({ kit: applyBrand(s.kit, change) })),
  load: (kit) => set({ kit }),
}));

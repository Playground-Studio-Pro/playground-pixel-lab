"use client";

import { create } from "zustand";

/**
 * Pixel Pocket's tier. One boolean for now: free exports carry a small "Pixel Pocket" mark, pro exports don't.
 * No payments here; a purchase flow sets `pro` later. Never saved.
 */
export const usePocketTier = create<{ pro: boolean }>(() => ({ pro: false }));

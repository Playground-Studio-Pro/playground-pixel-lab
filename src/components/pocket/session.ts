"use client";

import { create } from "zustand";
import type { DrawingPage, DrawingProposal } from "@/engines/guided-led";
import type { PocketScreen } from "./pocket-plan";
import { DEFAULT_ACCENT, parseThemePref, type StepId, type ThemePref } from "./pocket-ui";

/** Pocket's workspace state: where the operator is and what they've answered. Never saved itself; the project is. */

export type View = "home" | "new" | "flow";

export interface PocketDrawing {
  readonly url: string;
  readonly page: DrawingPage;
  readonly fileName: string;
  readonly proposal: Pick<DrawingProposal, "screens" | "gaps">;
  readonly notes: readonly string[];
}

interface PocketSession {
  view: View;
  step: StepId;
  name: string;
  screens: PocketScreen[];
  /** The counts were changed by hand, so a cabinet change no longer recomputes them from the drawing. */
  edited: boolean;
  cabinetId: string | null;
  outputChoiceId: string;
  drawing: PocketDrawing | null;
  busy: string | null;
  error: string | null;
  theme: ThemePref;
  /** Tints the glow. The brand kit sets it later. */
  accent: string;
  set(patch: Partial<PocketSession>): void;
  reset(patch?: Partial<PocketSession>): void;
}

const THEME_KEY = "pixel-pocket.theme";

export function readTheme(): ThemePref {
  try {
    return parseThemePref(localStorage.getItem(THEME_KEY));
  } catch {
    return parseThemePref(null);
  }
}

export function writeTheme(pref: ThemePref): void {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
}

const FRESH = {
  step: "drawing" as StepId,
  name: "",
  screens: [] as PocketScreen[],
  edited: false,
  cabinetId: null,
  outputChoiceId: "generic-1080",
  drawing: null,
  busy: null,
  error: null,
};

export const usePocket = create<PocketSession>((set, get) => ({
  view: "home",
  ...FRESH,
  theme: "dark",
  accent: DEFAULT_ACCENT,
  set: (patch) => set(patch),
  reset: (patch) => {
    const old = get().drawing;
    if (old) URL.revokeObjectURL(old.url);
    set({ ...FRESH, ...patch });
  },
}));

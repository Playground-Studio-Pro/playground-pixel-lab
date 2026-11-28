import type { CabinetProfile } from "@/domain/model";
import {
  countFor,
  EMPTY_GUIDED_RECORD,
  fitAxis,
  fitIssues,
  guidedOutputsNeeded,
  layoutFromProposal,
  sizeScreens,
  typed,
  type DrawingProposal,
  type GuidedRecord,
  type LaidOutScreen,
  type ProposedScreen,
  type ScreenSizing,
} from "@/engines/guided-led";

/**
 * Pixel Pocket's plan: screens as whole cabinets (columns × rows), turned into the guided flow's own types so every
 * number comes from the guided-led engine. Pure: no React, storage, clock or DOM.
 */

export interface PocketScreen {
  /** Stable key, the same one the guided record uses. */
  readonly key: string;
  readonly name: string;
  readonly columns: number;
  readonly rows: number;
  /** Space from the previous screen's right edge, micrometres. 0 for the first. */
  readonly gapBeforeUm: number;
  /** Distance below the highest screen's top, micrometres. */
  readonly yUm: number;
  /** Where the screen sits on the drawing, when it came from one. */
  readonly rect?: ProposedScreen["rect"];
}

export const MAX_CABINETS_PER_SIDE = 200;
export const MAX_POCKET_SCREENS = 12;

export function clampCount(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_CABINETS_PER_SIDE, Math.max(1, Math.round(n)));
}

/** "A", "B", … "Z", "AA": the default name of the n-th screen (0-based). */
export function screenName(index: number): string {
  let n = index;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Screen ${s}`;
}

/** A new screen with a key no other screen uses. */
export function addScreen(screens: readonly PocketScreen[], columns = 8, rows = 4): PocketScreen[] {
  if (screens.length >= MAX_POCKET_SCREENS) return [...screens];
  const used = new Set(screens.map((s) => s.key));
  let i = screens.length + 1;
  while (used.has(`p${i}`)) i++;
  const names = new Set(screens.map((s) => s.name.toLowerCase()));
  let n = screens.length;
  while (names.has(screenName(n).toLowerCase())) n++;
  return [...screens, { key: `p${i}`, name: screenName(n), columns: clampCount(columns), rows: clampCount(rows), gapBeforeUm: 0, yUm: 0 }];
}

/**
 * Screens read from a drawing, as whole cabinets of `cabinet`: each size goes to the nearest whole count (at least
 * one), as the guided flow's "keep" rounding does. Guessed values are taken as read here; the operator checks every
 * count on the next screen. Sizes the drawing doesn't give start at one cabinet.
 */
export function screensFromProposal(proposal: Pick<DrawingProposal, "screens" | "gaps">, cabinet: CabinetProfile): PocketScreen[] {
  const accepted = new Set(proposal.screens.flatMap((s) => [`width:${s.key}`, `height:${s.key}`, `top:${s.key}`]));
  const ordered = [...proposal.screens].sort((a, b) => a.rect.x - b.rect.x || a.rect.y - b.rect.y);
  for (let i = 0; i + 1 < ordered.length; i++) accepted.add(`gap:${ordered[i].key}:${ordered[i + 1].key}`);
  const layout = layoutFromProposal(proposal.screens, proposal.gaps, accepted);
  const count = (sizeUm: number | null, cabUm: number) => (sizeUm && sizeUm > 0 ? clampCount(countFor(fitAxis(sizeUm, cabUm), "keep")) : 1);
  const names = new Set<string>();
  return ordered.map((s, i) => {
    const laid = layout.ok ? layout.screens.find((l) => l.key === s.key) : undefined;
    let name = (s.name.value ?? "").trim() || screenName(i);
    if (names.has(name.toLowerCase())) name = `${name} ${i + 1}`;
    names.add(name.toLowerCase());
    return {
      key: s.key,
      name,
      columns: count(laid?.widthUm ?? s.width.value, cabinet.widthUm),
      rows: count(laid?.heightUm ?? s.height.value, cabinet.heightUm),
      gapBeforeUm: laid?.gapBeforeUm ?? (i > 0 ? (proposal.gaps.find((g) => g.left === ordered[i - 1].key && g.right === s.key)?.um.value ?? 0) : 0),
      yUm: laid?.yUm ?? s.top.value ?? 0,
      rect: s.rect,
    };
  });
}

/** Whether the drawing gives every size, top and gap, guesses included. When not, Pocket falls back as `screensFromProposal` says. */
export function drawingComplete(proposal: Pick<DrawingProposal, "screens" | "gaps">): boolean {
  const accepted = new Set(proposal.screens.flatMap((s) => [`width:${s.key}`, `height:${s.key}`, `top:${s.key}`]));
  const ordered = [...proposal.screens].sort((a, b) => a.rect.x - b.rect.x || a.rect.y - b.rect.y);
  for (let i = 0; i + 1 < ordered.length; i++) accepted.add(`gap:${ordered[i].key}:${ordered[i + 1].key}`);
  return layoutFromProposal(proposal.screens, proposal.gaps, accepted).ok;
}

/** The screens as the guided engine lays them out: exactly whole cabinets, so no rounding question is ever left. */
export function laidOut(screens: readonly PocketScreen[], cabinet: CabinetProfile): LaidOutScreen[] {
  return screens.map((s, i) => ({
    key: s.key,
    name: s.name.trim() || screenName(i),
    widthUm: clampCount(s.columns) * cabinet.widthUm,
    heightUm: clampCount(s.rows) * cabinet.heightUm,
    gapBeforeUm: i === 0 ? 0 : Math.max(0, Math.round(s.gapBeforeUm)),
    yUm: Math.max(0, Math.round(s.yUm)),
  }));
}

/** Problems with the names, in plain words: every screen needs its own. */
export function nameProblems(screens: readonly PocketScreen[]): string[] {
  const seen = new Map<string, number>();
  const out: string[] = [];
  screens.forEach((s, i) => {
    const n = s.name.trim();
    if (!n) out.push(`Screen ${i + 1} needs a name.`);
    else if (seen.has(n.toLowerCase())) out.push(`Two screens are called “${n}”.`);
    seen.set(n.toLowerCase(), i);
  });
  return out;
}

export type PocketPlan =
  | { readonly ok: true; readonly sized: readonly ScreenSizing[]; readonly outputs: number; readonly totalPx: { readonly width: number; readonly height: number } }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * Sizes the screens with the guided engine and counts the outputs of `size` they need, 1:1. A screen larger than one
 * output is a problem here: Pocket doesn't split screens yet; the pro app does.
 */
export function planPocket(screens: readonly PocketScreen[], cabinet: CabinetProfile | null, size: { width: number; height: number } | null): PocketPlan {
  const problems: string[] = [];
  if (screens.length === 0) problems.push("Add at least one screen.");
  if (!cabinet) problems.push("Choose a cabinet.");
  if (!size) problems.push("Choose how the screens are sent.");
  problems.push(...nameProblems(screens));
  if (problems.length || !cabinet || !size) return { ok: false, problems };
  const layout = laidOut(screens, cabinet);
  const result = sizeScreens(layout, { cabinets: Object.fromEntries(layout.map((s) => [s.key, cabinet])), rounding: {} });
  if (!result.ok) return { ok: false, problems: ["The screens couldn't be sized."] };
  const tooBig = fitIssues(result.screens, size);
  if (tooBig.length) {
    const names = tooBig.map((f) => `${f.name} (${f.widthPx}×${f.heightPx} px)`);
    return { ok: false, problems: [`Larger than one ${size.width}×${size.height} output: ${names.join(", ")}. Choose a larger output, or split it in the full app. Nothing is scaled.`] };
  }
  const outputs = guidedOutputsNeeded(result.screens, size);
  if (outputs === null) return { ok: false, problems: [`The screens need more than the outputs Pocket can plan. Use the full app.`] };
  const totalPx = { width: result.screens.reduce((n, s) => n + s.widthPx, 0), height: Math.max(...result.screens.map((s) => s.heightPx)) };
  return { ok: true, sized: result.screens, outputs, totalPx };
}

/**
 * The guided record Pocket saves with the project, so the pro app's guided flow reopens the same answers. Sizes are
 * stored as typed whole-cabinet sizes, so the record never needs a rounding answer.
 */
export function pocketRecord(
  screens: readonly PocketScreen[],
  cabinet: CabinetProfile,
  output: { choiceId: string; count: number },
  drawing: GuidedRecord["drawing"],
): GuidedRecord {
  const layout = laidOut(screens, cabinet);
  let x = 0;
  const proposed: ProposedScreen[] = layout.map((s, i) => {
    const rect = screens[i].rect ?? { x, y: s.yUm / 1000, width: s.widthUm / 1000, height: s.heightUm / 1000 };
    x = rect.x + rect.width + (layout[i + 1]?.gapBeforeUm ?? 0) / 1000;
    return { key: s.key, rect, name: typed(s.name), width: typed(s.widthUm), height: typed(s.heightUm), top: typed(s.yUm) };
  });
  const gaps = layout.slice(1).map((s, i) => ({ left: layout[i].key, right: s.key, um: typed(s.gapBeforeUm) }));
  return {
    ...EMPTY_GUIDED_RECORD,
    drawing,
    screens: proposed,
    gaps,
    sameCabinet: true,
    cabinetIds: { "*": cabinet.id },
    outputChoice: output.choiceId,
    outputCount: output.count,
  };
}

/** Pocket screens back from a saved guided record, for reopening a project. Null when the record isn't whole cabinets. */
export function screensFromRecord(record: GuidedRecord, cabinet: CabinetProfile): PocketScreen[] | null {
  const layout = layoutFromProposal(record.screens, record.gaps, new Set(record.accepted));
  if (!layout.ok) return null;
  const out: PocketScreen[] = [];
  for (const s of layout.screens) {
    const w = fitAxis(s.widthUm, cabinet.widthUm);
    const h = fitAxis(s.heightUm, cabinet.heightUm);
    if (!w.exact || !h.exact) return null;
    out.push({ key: s.key, name: s.name, columns: w.down, rows: h.down, gapBeforeUm: s.gapBeforeUm, yUm: s.yUm, rect: record.screens.find((p) => p.key === s.key)?.rect });
  }
  return out;
}

export interface StageBox {
  readonly key: string;
  readonly name: string;
  /** Stage space, micrometres: x from the left edge of the first screen, y down from the highest top. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Where each screen sits on stage, seen from the audience, for the review sketch. */
export function stageBoxes(screens: readonly PocketScreen[], cabinet: CabinetProfile): StageBox[] {
  return laidOut(screens, cabinet).reduce<StageBox[]>((out, s) => {
    const prev = out[out.length - 1];
    const x = prev ? prev.x + prev.w + s.gapBeforeUm : 0;
    return [...out, { key: s.key, name: s.name, x, y: s.yUm, w: s.widthUm, h: s.heightUm }];
  }, []);
}

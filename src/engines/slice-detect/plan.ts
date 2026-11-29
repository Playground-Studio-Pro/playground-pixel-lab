import type { CabinetProfile, Id, Project } from "@/domain/model";
import { px, um } from "@/domain/units";
import { right } from "../geometry";
import { resolveMapping, type ResolvedMapping } from "../mapping";
import { applyScreenPlan, clearScreens, DomainError, type OpContext, type PlannedScreen, type ScreenPlan } from "../project-ops";
import { validateProject, type ValidationIssue } from "../validation";
import type { Detection, DetectedRect } from "./detect";

/**
 * Import pixel map: from detected rectangles to screens. Each rectangle becomes one screen of whole cabinets, placed
 * 1:1 in one output at exactly the detected position. Every number shown afterwards comes from `resolveMapping` and
 * `validateProject` on the result. Pure.
 */

export interface SliceImportSettings {
  /** "replace" clears the project's screens first and reuses its first output; "add" keeps them. */
  readonly mode: "add" | "replace";
  /** Every imported screen uses this cabinet. */
  readonly cabinet: CabinetProfile;
  /** In "add" mode: an output already in the project, or a new output the size of the image. "replace" always makes it the image size. */
  readonly output: { readonly kind: "existing"; readonly id: Id } | { readonly kind: "new" };
  /** Indexes into `detection.rects` to import. */
  readonly selected: readonly number[];
}

/** What one detected rectangle would become. */
export interface SliceRow {
  readonly index: number;
  readonly rect: DetectedRect;
  /** Name it gets when imported. */
  readonly name: string;
  /** Whole cabinets across and down, or null when the rectangle isn't whole cabinets of the chosen size. */
  readonly columns: number | null;
  readonly rows: number | null;
  /** Why it can't be imported with this cabinet, in plain words. Null when it can. */
  readonly problem: string | null;
}

export interface SliceImportBuild {
  readonly rows: readonly SliceRow[];
  /** The project with the selected rows applied. Null when nothing can be built; use only when `ready`. */
  readonly project: Project | null;
  readonly mapping: ResolvedMapping | null;
  readonly issues: readonly ValidationIssue[];
  /** New screen ids, in the order of `selected`. */
  readonly screenIds: readonly Id[];
  /** Notes that don't block: soft edges, ignored pixels, output size. */
  readonly notes: readonly string[];
  /** Why it can't be applied yet. Empty when ready. */
  readonly blocking: readonly string[];
  readonly ready: boolean;
}

/** Space left on stage between screens already in the project and imported ones: 1 m, as Add screen does. */
const ADD_STAGE_OFFSET_UM = 1_000_000;

/** "Screen 1", "Screen 2", … skipping names the project already has. */
function freshNames(project: Project, n: number): string[] {
  const used = new Set(project.physical.screens.map((s) => s.name.trim().toLowerCase()));
  const out: string[] = [];
  for (let k = 1; out.length < n; k++) {
    const name = `Screen ${k}`;
    if (!used.has(name.toLowerCase())) out.push(name);
  }
  return out;
}

function sideList(sides: readonly string[]) {
  return sides.length === 1 ? sides[0] : `${sides.slice(0, -1).join(", ")} and ${sides[sides.length - 1]}`;
}

/** The rows for a detection and a cabinet, without building anything. */
export function sliceRows(project: Project, detection: Detection, cabinet: CabinetProfile, mode: SliceImportSettings["mode"]): SliceRow[] {
  const names = freshNames(mode === "replace" ? clearScreens(project) : project, detection.rects.length);
  return detection.rects.map((rect, index) => {
    const exactX = rect.width % cabinet.pixelsX === 0, exactY = rect.height % cabinet.pixelsY === 0;
    const problem =
      exactX && exactY
        ? null
        : `${rect.width}×${rect.height} isn't whole ${cabinet.pixelsX}×${cabinet.pixelsY} cabinets` +
          (exactX ? "" : ` (${rect.width} ÷ ${cabinet.pixelsX} = ${(rect.width / cabinet.pixelsX).toFixed(2)})`) +
          (exactY ? "" : ` (${rect.height} ÷ ${cabinet.pixelsY} = ${(rect.height / cabinet.pixelsY).toFixed(2)})`) +
          ".";
    return {
      index,
      rect,
      name: names[index],
      columns: exactX ? rect.width / cabinet.pixelsX : null,
      rows: exactY ? rect.height / cabinet.pixelsY : null,
      problem,
    };
  });
}

function blockingErrors(before: readonly ValidationIssue[], after: readonly ValidationIssue[], newIds: ReadonlySet<Id>): ValidationIssue[] {
  const old = new Set(before.filter((i) => i.severity === "error").map((i) => `${i.code}|${i.message}`));
  return after.filter((i) => i.severity === "error" && (i.screenIds.some((id) => newIds.has(id)) || (i.screenIds.length === 0 && !old.has(`${i.code}|${i.message}`))));
}

/** Builds the project the selected rectangles would make. Same inputs and ids give the same result. */
export function buildSliceImport(project: Project, detection: Detection, settings: SliceImportSettings, ctx: OpContext): SliceImportBuild {
  const rows = sliceRows(project, detection, settings.cabinet, settings.mode);
  const selected = [...new Set(settings.selected)].sort((a, b) => a - b);
  for (const i of selected) if (!Number.isSafeInteger(i) || i < 0 || i >= rows.length) throw new DomainError(`No detected rectangle ${i + 1}.`);

  const notes: string[] = [];
  const blocking: string[] = [];
  const empty = (why: string[]): SliceImportBuild => ({ rows, project: null, mapping: null, issues: [], screenIds: [], notes, blocking: why, ready: false });

  if (selected.length === 0) return empty(["Choose at least one rectangle to import."]);
  const bad = selected.map((i) => rows[i]).filter((r) => r.problem);
  if (bad.length) return empty(bad.map((r) => `${r.name}: ${r.problem} Untick it or choose another cabinet.`));

  const replace = settings.mode === "replace";
  const base = replace ? clearScreens(project) : project;
  const baseMapping = resolveMapping(base);
  const canvas = base.content.canvases[0];

  // Output: the image is that output's pixel space, so positions are used as they are.
  let output: PlannedScreen["output"];
  let newOutputs: ScreenPlan["newOutputs"] = [];
  if (replace || settings.output.kind === "new") {
    output = { kind: "new", index: 0 };
    newOutputs = [{ width: px(detection.width), height: px(detection.height) }];
  } else {
    const id = settings.output.id;
    const existing = baseMapping.outputs.find((o) => o.outputId === id);
    if (!existing) throw new DomainError("That output isn't in the project.");
    output = { kind: "existing", id };
    if (existing.sizing === "fixed" && (existing.width !== detection.width || existing.height !== detection.height)) {
      notes.push(`${existing.name} is ${existing.width}×${existing.height} and the pixel map is ${detection.width}×${detection.height}. Positions are used as they are, nothing is scaled.`);
    }
  }

  // Content: the same shape as the map, to the right of any content already there.
  const bounds = baseMapping.master.contentBounds;
  const masterX0 = Math.max(canvas.originX, bounds && bounds.width > 0 ? right(bounds) : canvas.originX);
  const masterY0 = canvas.originY;

  // Stage: the map's pixel positions at the cabinet's size per pixel, floored to whole micrometres.
  const stageX0 = baseMapping.screens.length ? Math.max(...baseMapping.screens.map((s) => right(s.stage))) + ADD_STAGE_OFFSET_UM : 0;
  const c = settings.cabinet;
  const planned: PlannedScreen[] = selected.map((i) => {
    const r = rows[i];
    return {
      name: r.name,
      cabinet: c,
      columns: r.columns!,
      rows: r.rows!,
      stageX: um(stageX0 + Math.floor((r.rect.x * c.widthUm) / c.pixelsX)),
      stageY: um(Math.floor((r.rect.y * c.heightUm) / c.pixelsY)),
      masterX: px(masterX0 + r.rect.x),
      masterY: px(masterY0 + r.rect.y),
      output,
      outputX: px(r.rect.x),
      outputY: px(r.rect.y),
    };
  });

  const applied = applyScreenPlan(base, { screens: planned, newOutputs }, ctx, { reuseFirstOutput: replace });
  const mapping = resolveMapping(applied.project);
  const issues = validateProject(applied.project, mapping);
  const newIds = new Set(applied.screenIds);
  for (const issue of blockingErrors(validateProject(base, baseMapping), issues, newIds)) blocking.push(issue.message);

  for (const i of selected) {
    const r = rows[i];
    if (r.rect.softEdges.length) notes.push(`${r.name}: blended pixels along its ${sideList(r.rect.softEdges)} edge. The real edge may be further out: check its size.`);
    if (r.rect.holes > 0) notes.push(`${r.name}: ${r.rect.holes} ${r.rect.holes === 1 ? "pixel" : "pixels"} inside it aren't its colour (labels or noise), ignored.`);
  }

  return { rows, project: applied.project, mapping, issues, screenIds: applied.screenIds, notes, blocking, ready: blocking.length === 0 };
}

/**
 * Cabinets ranked by how many detected rectangles are whole cabinets of their pixel size, most first; ties keep the
 * given order. Cabinets that fit none are left out.
 */
export function rankCabinets(detection: Detection, cabinets: readonly CabinetProfile[]): { cabinet: CabinetProfile; fits: number }[] {
  return cabinets
    .map((cabinet, order) => ({ cabinet, order, fits: detection.rects.filter((r) => r.width % cabinet.pixelsX === 0 && r.height % cabinet.pixelsY === 0).length }))
    .filter((c) => c.fits > 0)
    .sort((a, b) => b.fits - a.fits || a.order - b.order)
    .map(({ cabinet, fits }) => ({ cabinet, fits }));
}

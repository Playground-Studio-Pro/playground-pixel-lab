import type { Project } from "@/domain/model";
import { formatMm } from "@/domain/units";
import type { ResolvedMapping } from "@/engines/mapping";
import { H264_LIMITS, videoTargets } from "@/engines/video-targets";

/**
 * Content spec sheet: the handoff a content creator needs to make files that land 1:1 on the wall. Pure: every value
 * comes from `resolveMapping` and the project, nothing is measured or rounded here, and the time is injected.
 *
 * Positions name their space: `master` (the whole composition) or `output` (one video signal).
 */

export interface SpecScreen {
  readonly name: string;
  /** Identification colour, as the project stores it. */
  readonly color: string;
  readonly cabinetName: string;
  readonly columns: number;
  readonly rows: number;
  readonly cabinetCount: number;
  readonly widthPx: number;
  readonly heightPx: number;
  /** Physical size as millimetre strings from integer micrometres, for example "6000" or "499.98". */
  readonly widthMm: string;
  readonly heightMm: string;
  readonly canvasName: string;
  /** Top-left on the master canvas. */
  readonly masterX: number;
  readonly masterY: number;
  /** Degrees, positive clockwise. 0 when straight. */
  readonly rotation: number;
  readonly flip: "none" | "h" | "v" | "hv";
}

export interface SpecSlice {
  /** "Center", or "Center · part 2/3" for a split screen. */
  readonly label: string;
  readonly color: string;
  /** Top-left and size in output space. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Where the slice reads from, in master space. */
  readonly masterX: number;
  readonly masterY: number;
}

export interface SpecOutput {
  /** "OUT 1 · Main". */
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly slices: readonly SpecSlice[];
}

export interface SpecFile {
  /** What the file is for: "Master canvas", an output label, or a screen name. */
  readonly target: string;
  readonly kind: "master" | "output" | "screen";
  readonly width: number;
  readonly height: number;
  /** The name Pixel Lab gives this file, with `CONTENT` and `N` (seconds) for the creator to fill in. */
  readonly filename: string;
  /** Why H.264 can't carry it at this size, or null. Never scaled. */
  readonly problem: string | null;
}

export interface ContentSpecSheet {
  readonly projectName: string;
  readonly client: string;
  readonly venue: string;
  readonly revision: number;
  readonly generatedAt: string;
  readonly master: { readonly width: number; readonly height: number };
  readonly screens: readonly SpecScreen[];
  readonly unresolved: readonly { readonly name: string; readonly reason: string }[];
  readonly outputs: readonly SpecOutput[];
  readonly fps: number;
  readonly codec: string;
  readonly codecLimits: string;
  readonly filePattern: string;
  readonly files: readonly SpecFile[];
  readonly notes: readonly string[];
}

export interface ContentSpecOptions {
  /** Content frame rate. Content FPS only: never the LED refresh rate. */
  readonly fps: number;
  /** ISO 8601 time the sheet was made, injected. */
  readonly generatedAt: string;
}

export const CONTENT_PLACEHOLDER = "CONTENT";
export const SECONDS_PLACEHOLDER = "N";
export const CODEC = "H.264 (MP4), no audio, square pixels";

/** The same slugs as `exports/gate.ts#slugify`, repeated here so the engine stays free of export modules. */
export function slug(name: string): string {
  const s = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "untitled";
}

/**
 * The MP4 name Pixel Lab writes: `<project>-<content>-<target>-<W>x<H>-<fps>fps-<seconds>s.mp4`. Every part but the
 * size and rate is already a slug, or a placeholder.
 */
export function mp4Filename(parts: { project: string; content: string; target: string; width: number | string; height: number | string; fps: number; seconds: number | string }): string {
  return `${parts.project}-${parts.content}-${parts.target}-${parts.width}x${parts.height}-${parts.fps}fps-${parts.seconds}s.mp4`;
}

const UNRESOLVED_REASON: Readonly<Record<ResolvedMapping["unresolved"][number]["reason"], string>> = {
  "missing-cabinet": "its cabinet isn't in the project",
  "missing-region": "it has no place in the content layout",
  "missing-canvas": "its canvas isn't in the project",
  "missing-slice": "it has no place in the output layout",
  "missing-output": "its output isn't in the project",
};

export function buildContentSpec(project: Project, mapping: ResolvedMapping, options: ContentSpecOptions): ContentSpecSheet {
  const { fps, generatedAt } = options;
  if (!Number.isInteger(fps) || fps <= 0) throw new RangeError(`Frame rate must be a whole number above 0, got ${fps}.`);
  const canvasName = (id: string) => mapping.canvases.find((c) => c.canvasId === id)?.name ?? "";
  const projectSlug = slug(project.meta.name);

  const screens: SpecScreen[] = mapping.screens.map((s) => ({
    name: s.name,
    color: s.color,
    cabinetName: s.cabinet.name,
    columns: s.columns,
    rows: s.rows,
    cabinetCount: s.spec.cabinetCount,
    widthPx: s.spec.pixelWidth,
    heightPx: s.spec.pixelHeight,
    widthMm: formatMm(s.spec.widthUm),
    heightMm: formatMm(s.spec.heightUm),
    canvasName: canvasName(s.canvasId),
    masterX: s.masterRect.x,
    masterY: s.masterRect.y,
    rotation: s.rotation,
    flip: s.flip,
  }));

  const outputs: SpecOutput[] = mapping.outputs.map((o, i) => ({
    label: `OUT ${i + 1} · ${o.name}`,
    width: o.width,
    height: o.height,
    slices: mapping.screens.flatMap((s) =>
      s.parts
        .filter((p) => p.outputId === o.outputId)
        .map((p) => ({
          label: p.count === 1 ? s.name : `${s.name} · part ${p.index}/${p.count}`,
          color: s.color,
          x: p.outputRect.x,
          y: p.outputRect.y,
          width: p.outputRect.width,
          height: p.outputRect.height,
          masterX: p.masterRect.x,
          masterY: p.masterRect.y,
        })),
    ),
  }));

  // Screens get distinct slugs the way the batch export names them; outputs and the master use their label's slug.
  const targets = videoTargets(mapping);
  const screenTargets = targets.filter((t) => t.kind === "screen");
  const screenSlugs = distinctScreenSlugs(screenTargets.map((t) => t.label));
  const files: SpecFile[] = targets.map((t) => {
    const targetSlug = t.kind === "screen" ? screenSlugs[screenTargets.indexOf(t)] : slug(t.label);
    return {
      target: t.label,
      kind: t.kind,
      width: t.width,
      height: t.height,
      filename: mp4Filename({ project: projectSlug, content: CONTENT_PLACEHOLDER, target: targetSlug, width: t.width, height: t.height, fps, seconds: SECONDS_PLACEHOLDER }),
      problem: t.problem,
    };
  });

  const notes = [
    "All positions are whole pixels, origin top-left, x right, y down. Master positions are in the master canvas; slice positions are in their output.",
    "Deliver every file at exactly its size: nothing is scaled, padded or cropped on the way to the wall.",
    `Content frame rate is ${fps} fps. It is not the LED refresh rate of the wall.`,
    ...(screens.some((s) => s.rotation !== 0 || s.flip !== "none") ? ["A rotated or mirrored screen reads its master region turned about its centre: check those screens in the Pixel Lab preview."] : []),
  ];

  return {
    projectName: project.meta.name,
    client: project.meta.client,
    venue: project.meta.venue,
    revision: project.meta.revision,
    generatedAt,
    master: { width: mapping.master.width, height: mapping.master.height },
    screens,
    unresolved: mapping.unresolved.map((u) => ({ name: u.name, reason: UNRESOLVED_REASON[u.reason] })),
    outputs,
    fps,
    codec: CODEC,
    codecLimits: `Up to ${H264_LIMITS.maxSide} px a side and ${H264_LIMITS.maxPixels.toLocaleString("en-US")} px in all; even width and height.`,
    filePattern: mp4Filename({ project: "<project>", content: "<content>", target: "<target>", width: "<W>", height: "<H>", fps, seconds: "<seconds>" }),
    files,
    notes,
  };
}

/** One distinct slug per screen name, capped at 60 characters, as `modules/output/batch-export.ts` names files. */
export function distinctScreenSlugs(names: readonly string[]): string[] {
  const slugs = names.map((n) => slug(n).slice(0, 60).replace(/-+$/, ""));
  const taken = new Set(slugs);
  const used = new Set<string>();
  return slugs.map((s) => {
    let candidate = s;
    for (let n = 2; used.has(candidate) || (candidate !== s && taken.has(candidate)); n++) candidate = `${s}-${n}`;
    used.add(candidate);
    return candidate;
  });
}

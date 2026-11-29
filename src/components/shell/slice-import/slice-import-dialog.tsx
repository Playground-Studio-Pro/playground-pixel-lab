"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCabinetOptions } from "@/components/workspace/cabinet-options";
import { SelectField } from "@/components/workspace/fields";
import type { Project } from "@/domain/model";
import * as ops from "@/engines/project-ops";
import { buildSliceImport, detectSlices, rankCabinets, sliceRows, type Detection, type SliceImportSettings } from "@/engines/slice-detect";
import { cn } from "@/lib/utils";
import { opContext, useApp } from "@/state/store";

/**
 * Import pixel map: read a PNG, show what was found, let the user choose, then create the screens in one edit (one
 * undo step). Every number shown comes from the slice-detect engine. Workspace state only until Apply.
 */

export interface LoadedMap {
  readonly fileName: string;
  readonly bitmap: ImageBitmap;
  readonly detection: Detection;
}

/** Decodes an image file to straight RGBA without colour conversion, and runs the detector on it. */
export async function loadPixelMap(file: File): Promise<LoadedMap> {
  const bitmap = await createImageBitmap(file, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const g = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
  if (!g) throw new Error("This browser can't read the image.");
  g.drawImage(bitmap, 0, 0);
  const { data } = g.getImageData(0, 0, bitmap.width, bitmap.height);
  return { fileName: file.name, bitmap, detection: detectSlices({ width: bitmap.width, height: bitmap.height, data }) };
}

function previewContext(): ops.OpContext {
  let n = 0;
  return { newId: () => `preview-slice-${++n}`, now: () => "1970-01-01T00:00:00.000Z" };
}

const NEW_OUTPUT = "__new__";

function MapPreview({ map, selected, problems, onToggle }: { map: LoadedMap; selected: ReadonlySet<number>; problems: ReadonlySet<number>; onToggle(i: number): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height, rects, ambiguous } = map.detection;
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, width, height);
    g.drawImage(map.bitmap, 0, 0);
  }, [map, width, height]);
  // Stroke widths in image pixels so they stay visible at any zoom.
  const stroke = Math.max(2, Math.round(Math.max(width, height) / 400));
  const font = Math.max(12, Math.round(Math.max(width, height) / 50));
  return (
    <div className="relative w-full overflow-hidden rounded border border-border bg-black" style={{ aspectRatio: `${width} / ${height}` }}>
      <canvas ref={ref} width={width} height={height} className="absolute inset-0 size-full opacity-60" style={{ imageRendering: "pixelated" }} />
      <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 size-full" aria-label="Detected rectangles">
        <defs>
          <pattern id="slice-hatch" width={font} height={font} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2={font} stroke="var(--destructive)" strokeWidth={stroke} />
          </pattern>
        </defs>
        {ambiguous.map((a, i) => (
          <rect key={`a${i}`} x={a.x} y={a.y} width={a.width} height={a.height} fill="url(#slice-hatch)" stroke="var(--destructive)" strokeWidth={stroke} strokeDasharray={`${stroke * 3} ${stroke * 2}`} />
        ))}
        {rects.map((r, i) => {
          const on = selected.has(i);
          const bad = problems.has(i);
          return (
            <g key={i} onClick={() => onToggle(i)} className="cursor-pointer">
              <rect
                x={r.x + stroke / 2}
                y={r.y + stroke / 2}
                width={Math.max(0, r.width - stroke)}
                height={Math.max(0, r.height - stroke)}
                fill={on ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.45)"}
                stroke={bad ? "var(--destructive)" : on ? "white" : "rgba(255,255,255,0.35)"}
                strokeWidth={stroke}
              />
              <text x={r.x + font * 0.4} y={r.y + font * 1.1} fontSize={font} fill="white" fontFamily="ui-monospace, monospace" style={{ paintOrder: "stroke", stroke: "black", strokeWidth: stroke }}>
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SliceImportDialog({ map, onClose }: { map: LoadedMap; onClose(): void }) {
  const project = useApp((s) => s.project) as Project;
  const cabinetChoices = useCabinetOptions();
  const detection = map.detection;

  const ranked = useMemo(() => rankCabinets(detection, cabinetChoices.map((o) => o.cabinet)), [detection, cabinetChoices]);
  const [cabinetId, setCabinetId] = useState(() => ranked[0]?.cabinet.id ?? cabinetChoices[0]?.cabinet.id ?? "");
  const cabinet = cabinetChoices.find((o) => o.cabinet.id === cabinetId)?.cabinet ?? null;
  const [mode, setMode] = useState<SliceImportSettings["mode"]>(project.physical.screens.length === 0 ? "replace" : "add");
  const [outputId, setOutputId] = useState(NEW_OUTPUT);
  const rows = useMemo(() => (cabinet ? sliceRows(project, detection, cabinet, mode) : []), [project, detection, cabinet, mode]);
  const problems = useMemo(() => new Set(rows.filter((r) => r.problem).map((r) => r.index)), [rows]);
  const [unticked, setUnticked] = useState<ReadonlySet<number>>(new Set());
  // Rows that can't be imported start unticked; ticking them shows why.
  const selected = useMemo(() => new Set(rows.map((r) => r.index).filter((i) => !unticked.has(i) && !problems.has(i))), [rows, unticked, problems]);
  const [forced, setForced] = useState<ReadonlySet<number>>(new Set());
  const chosen = useMemo(() => [...new Set([...selected, ...forced])].sort((a, b) => a - b), [selected, forced]);

  const toggle = (i: number) => {
    if (problems.has(i)) {
      setForced((f) => {
        const n = new Set(f);
        if (n.has(i)) n.delete(i);
        else n.add(i);
        return n;
      });
      return;
    }
    setUnticked((u) => {
      const n = new Set(u);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  };

  const settings = useMemo<SliceImportSettings | null>(
    () => (cabinet ? { mode, cabinet, output: mode === "add" && outputId !== NEW_OUTPUT ? { kind: "existing", id: outputId } : { kind: "new" }, selected: chosen.filter((i) => i < rows.length) } : null),
    [cabinet, mode, outputId, chosen, rows.length],
  );
  const preview = useMemo(() => {
    if (!settings || rows.length === 0) return null;
    try {
      return buildSliceImport(project, detection, settings, previewContext());
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }, [project, detection, settings, rows.length]);

  const apply = () => {
    if (!settings) return;
    let made: string[] = [];
    try {
      useApp.getState().edit((p) => {
        const build = buildSliceImport(p, detection, settings, opContext);
        if (!build.ready || !build.project) throw new ops.DomainError(build.blocking[0] ?? "Nothing to import.");
        made = [...build.screenIds];
        return build.project;
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      return;
    }
    const app = useApp.getState();
    app.select({ kind: "screens", ids: made });
    app.setView("output");
    requestAnimationFrame(() => useApp.getState().fit());
    toast.success(`Created ${made.length} ${made.length === 1 ? "screen" : "screens"} from ${map.fileName}. Undo puts the project back.`);
    onClose();
  };

  const build = preview && "rows" in preview ? preview : null;
  const error = preview && "error" in preview ? preview.error : null;
  const cabinetItems = cabinetChoices.map((o) => {
    const fit = ranked.find((r) => r.cabinet.id === o.cabinet.id)?.fits ?? 0;
    return { value: o.cabinet.id, label: `${o.cabinet.name} · ${o.cabinet.pixelsX}×${o.cabinet.pixelsY} px · fits ${fit} of ${detection.rects.length}`, group: o.group };
  });
  const outputItems = [{ value: NEW_OUTPUT, label: `New output, ${detection.width}×${detection.height}` }, ...project.output.outputs.map((o) => ({ value: o.id, label: o.name }))];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-5xl" data-testid="slice-import">
        <DialogHeader>
          <DialogTitle>Import pixel map</DialogTitle>
          <DialogDescription>
            {map.fileName}, {detection.width}×{detection.height} px. Found {detection.rects.length} {detection.rects.length === 1 ? "rectangle" : "rectangles"}
            {detection.ambiguous.length > 0 && `, ${detection.ambiguous.length} unclear`}. Check them before creating screens.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-2">
            <MapPreview map={map} selected={new Set(chosen)} problems={problems} onToggle={toggle} />
            <p className="text-xs text-muted-foreground">
              Positions are output pixels, read 1:1 from the image. Click a rectangle to leave it out.
              {detection.ignoredPixels > 0 && ` ${detection.ignoredPixels.toLocaleString("en-US")} pixels belong to no screen (labels, blended edges, noise) and are ignored.`}
            </p>
            {detection.ambiguous.length > 0 && (
              <div className="rounded border border-destructive/50 bg-destructive/10 p-2 text-xs" role="status">
                <p className="font-medium">Not imported: unclear regions (hatched)</p>
                <ul className="mt-1 list-disc pl-4">
                  {detection.ambiguous.map((a, i) => (
                    <li key={i}>
                      {a.width}×{a.height} at {a.x}, {a.y} ({a.color}):{" "}
                      {a.reason === "overlap" ? `overlaps ${a.others.join(", ")}` : `only ${Math.floor(a.fill * 100)} % filled, not one rectangle`}. Add it by hand.
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <SelectField label="Cabinet" value={cabinetId} items={cabinetItems} onChange={setCabinetId} />
            <div className="grid grid-cols-2 gap-2">
              <SelectField
                label="Screens"
                value={mode}
                items={[
                  { value: "add", label: "Add to project" },
                  { value: "replace", label: "Replace all screens" },
                ]}
                onChange={(v) => setMode(v as SliceImportSettings["mode"])}
              />
              <SelectField label="Output" value={mode === "replace" ? NEW_OUTPUT : outputId} items={outputItems} onChange={setOutputId} disabled={mode === "replace"} />
            </div>

            <div className="rounded border border-border">
              <div className="grid grid-cols-[1.5rem_1.5rem_minmax(0,1fr)_auto] gap-x-2 border-b border-border px-2 py-1 text-[11px] text-muted-foreground">
                <span />
                <span>#</span>
                <span>Output rectangle (x, y, w×h)</span>
                <span>Cabinets</span>
              </div>
              <ul className="max-h-64 overflow-y-auto">
                {rows.map((r) => {
                  const on = chosen.includes(r.index);
                  return (
                    <li key={r.index} className={cn("border-b border-border/50 px-2 py-1 last:border-b-0", !on && "opacity-60")}>
                      <label className="grid cursor-pointer grid-cols-[1.5rem_1.5rem_minmax(0,1fr)_auto] items-center gap-x-2 text-xs tabular-nums">
                        <input type="checkbox" checked={on} onChange={() => toggle(r.index)} aria-label={`Import rectangle ${r.index + 1}`} />
                        <span className="flex items-center gap-1">
                          <span className="size-2.5 rounded-[2px]" style={{ background: r.rect.color }} aria-hidden />
                          {r.index + 1}
                        </span>
                        <span className="truncate font-mono">
                          {r.rect.x}, {r.rect.y}, {r.rect.width}×{r.rect.height}
                        </span>
                        <span className={cn("font-mono", r.problem && "text-destructive")}>{r.columns !== null && r.rows !== null ? `${r.columns}×${r.rows}` : "not whole"}</span>
                      </label>
                      {r.problem && on && <p className="mt-0.5 pl-8 text-[11px] text-destructive">{r.problem}</p>}
                      {r.rect.softEdges.length > 0 && <p className="mt-0.5 pl-8 text-[11px] text-amber-500">Blended edge: {r.rect.softEdges.join(", ")}. Check the size.</p>}
                    </li>
                  );
                })}
                {rows.length === 0 && <li className="px-2 py-2 text-xs text-muted-foreground">No rectangles found. Screens must be flat colours on black.</li>}
              </ul>
            </div>

            {build && build.notes.length > 0 && (
              <ul className="list-disc rounded bg-muted p-2 pl-6 text-xs text-muted-foreground">
                {build.notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            )}
            {(error || (build && build.blocking.length > 0)) && (
              <ul className="list-disc rounded border border-destructive/50 bg-destructive/10 p-2 pl-6 text-xs" role="alert">
                {error ? <li>{error}</li> : build!.blocking.map((b) => <li key={b}>{b}</li>)}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={apply} disabled={!build?.ready} data-testid="slice-import-apply">
            {build?.ready ? `Create ${build.screenIds.length} ${build.screenIds.length === 1 ? "screen" : "screens"}` : "Create screens"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Cast, Clapperboard, Download, RotateCcw } from "lucide-react";
import { useCalibrationFont } from "@/components/shell/calibration/calibration-view";
import { guidedCards } from "@/components/shell/guided-led/cards";
import { cardPng, download } from "@/components/shell/guided-led/export";
import { assertExportable, slugify } from "@/exports/gate";
import { videoTargets } from "@/engines/video-targets";
import { DEFAULT_HOLD_SECONDS, exportSeconds, BUILD_TIME } from "@/modules/output/export-duration";
import { useWallBuild } from "@/modules/content/wall-build-store";
import { useApp } from "@/state/store";
import type { FrameInput } from "@/preview/contract";
import { Card, Note, Pill } from "./parts";
import { usePocket } from "./session";
import { cn } from "@/lib/utils";

type Status = { kind: "idle" } | { kind: "busy"; text: string } | { kind: "ok"; text: string } | { kind: "bad"; text: string } | { kind: "info"; text: string };

/** The result: preview a test card, then save it, export the Wall Build video or send it to a display. */
export function ResultStep() {
  const mapping = useApp((s) => s.mapping);
  const project = useApp((s) => s.project);
  const issues = useApp((s) => s.issues);
  const font = useCalibrationFont();
  const cards = useMemo(() => (mapping ? guidedCards(mapping, { only: null }) : []), [mapping]);
  const [index, setIndex] = useState(0);
  const card = cards[Math.min(index, cards.length - 1)];
  const canvas = useRef<HTMLCanvasElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !card) return;
    const scale = Math.min(1, 1400 / card.frame.width);
    el.width = Math.max(1, Math.round(card.frame.width * scale));
    el.height = Math.max(1, Math.round(card.frame.height * scale));
    const ctx = el.getContext("2d");
    if (!ctx) return;
    let live = true;
    void import("@/components/shell/calibration/draw").then(({ drawCalibration }) => {
      if (!live) return;
      const options = { scale, fontFamily: font, logo: null, frame: 0, fps: 30 as const };
      drawCalibration(ctx, card.frame, options, "static");
      drawCalibration(ctx, card.frame, options, "counters");
    });
    return () => {
      live = false;
    };
  }, [card, font]);

  useEffect(() => () => abort.current?.abort(), []);

  if (!mapping || !project || !card) {
    return (
      <>
        <Note>This project has no screens yet.</Note>
        <Pill className="self-start" onClick={() => usePocket.getState().set({ step: "setup" })}>Set up the screens</Pill>
      </>
    );
  }
  const errors = issues.filter((i) => i.severity === "error");
  const busy = status.kind === "busy";

  const savePng = async () => {
    setStatus({ kind: "busy", text: "Making the PNG…" });
    try {
      const f = await cardPng(card, font);
      download(f.blob, f.name);
      setStatus({ kind: "ok", text: `Saved ${f.name}, ${f.width}×${f.height}, one pixel per LED pixel.` });
    } catch (e) {
      setStatus({ kind: "bad", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const exportVideo = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setExporting(true);
    setStatus({ kind: "busy", text: "Preparing the build video…" });
    try {
      assertExportable(issues);
      const target = videoTargets(mapping).find((t) => t.kind === "master" && !t.problem) ?? videoTargets(mapping).find((t) => !t.problem);
      if (!target) throw new Error("No part of this wall fits the device's video encoder. Use the full app's Output studio.");
      const settings = { ...useWallBuild.getState().settings };
      const fps = 30;
      const seconds = exportSeconds({ key: BUILD_TIME, holdSeconds: DEFAULT_HOLD_SECONDS }, settings.buildSeconds);
      const master: Omit<FrameInput, "frame" | "fps"> = {
        width: mapping.master.width,
        height: mapping.master.height,
        screens: mapping.screens.map((s) => ({ id: s.screenId, name: s.name, x: s.masterRect.x, y: s.masterRect.y, width: s.masterRect.width, height: s.masterRect.height })),
        context: { project, mapping },
      };
      const [{ createWallBuildExportSource }, { targetSource }, { exportMp4 }] = await Promise.all([
        import("@/modules/output/export-sources"),
        import("@/modules/output/target-source"),
        import("@/modules/output/video-export"),
      ]);
      const source = await createWallBuildExportSource(settings);
      const frames = fps * seconds;
      const step = Math.max(1, Math.floor(frames / 50));
      const blob = await exportMp4({
        source: targetSource(source, target, master),
        input: { screens: master.screens, context: master.context },
        width: target.width,
        height: target.height,
        fps,
        frames,
        signal: controller.signal,
        onProgress: (done, total) => (done % step === 0 || done === total) && setStatus({ kind: "busy", text: `Encoding the build video… ${Math.round((done / total) * 100)}%` }),
      });
      const name = `${slugify(project.meta.name)}-wall-build-${slugify(target.label)}-${target.width}x${target.height}-${fps}fps-${seconds}s.mp4`;
      download(blob, name);
      setStatus({ kind: "ok", text: `Saved ${name}, ${(blob.size / 1_000_000).toFixed(1)} MB.` });
    } catch (e) {
      setStatus(controller.signal.aborted ? { kind: "info", text: "Video export cancelled." } : { kind: "bad", text: e instanceof Error ? e.message : String(e) });
    } finally {
      abort.current = null;
      setExporting(false);
    }
  };

  return (
    <>
      <Card className="flex flex-col gap-3 p-3">
        <canvas ref={canvas} className="block h-auto w-full rounded-lg bg-black" role="img" aria-label={`${card.target.label}, ${card.frame.width} × ${card.frame.height} px`} />
        <div className="flex items-baseline justify-between gap-3 px-1">
          <span className="min-w-0 truncate text-sm font-medium">{card.target.label}</span>
          <span className="pocket-muted shrink-0 text-sm tabular-nums">{card.frame.width}×{card.frame.height}</span>
        </div>
      </Card>
      {cards.length > 1 && (
        <div role="tablist" aria-label="Test cards" className="flex flex-wrap gap-2">
          {cards.map((c, i) => (
            <button key={c.fileName} type="button" role="tab" aria-selected={c === card} onClick={() => setIndex(i)} className={cn("pocket-pill", c === card && "border-[var(--p-solid)] bg-[var(--p-solid)] text-[var(--p-solid-fg)] hover:bg-[var(--p-solid)]")} data-size="sm">
              {c.kind === "output" ? `OUT ${mapping.outputs.findIndex((o) => o.outputId === c.target.id) + 1}` : c.target.label}
            </button>
          ))}
        </div>
      )}
      {errors.length > 0 && <Note tone="bad">The project has {errors.length} {errors.length === 1 ? "error" : "errors"}: {errors[0].message}</Note>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Pill solid disabled={busy || errors.length > 0} onClick={() => void savePng()}>
          <Download size={18} />
          Save PNG
        </Pill>
        {exporting ? (
          <Pill onClick={() => abort.current?.abort()}>Cancel video</Pill>
        ) : (
          <Pill disabled={busy || errors.length > 0} onClick={() => void exportVideo()}>
            <Clapperboard size={18} />
            Export MP4
          </Pill>
        )}
        <Pill className="sm:col-span-2" disabled={busy} onClick={() => setStatus({ kind: "info", text: "Showing on an external display comes with the iPhone app: HDMI or AirPlay needs a small native plugin. Not available here yet." })}>
          <Cast size={18} />
          Show on external display
        </Pill>
      </div>
      {status.kind !== "idle" && <Note tone={status.kind === "busy" ? "info" : status.kind} live>{status.text}</Note>}
      <p className="pocket-muted text-xs leading-snug">Each cabinet shows its id, screen·row·column from the top-left, and each screen its name and a TOP mark. The video is the Wall Build: LED workers build the wall, then it holds for {DEFAULT_HOLD_SECONDS} s.</p>
      <Pill size="sm" className="self-start" onClick={() => usePocket.getState().set({ step: "setup" })}>
        <RotateCcw size={16} />
        Change the screens
      </Pill>
    </>
  );
}

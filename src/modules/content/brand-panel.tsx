"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Section } from "@/components/workspace/fields";
import { FINALE_TICKS, isBranded, MAX_BRAND_NAME, type BrandKit } from "@/engines/content/brand";
import { TICKS_PER_SECOND } from "@/engines/content/wall-build/plan";
import type { FrameInput } from "@/preview/contract";
import { useApp } from "@/state/store";
import { createCalibrationSource, prepareCalibrationSource } from "@/modules/output/calibration-source";
import { BrandLogoError, logoFromFile, updateBrandKit, useBrandKit } from "./brand-api";
import { brandLogoRaster, onBrandLogoReady, prepareBrandLogo } from "./brand-logo";
import { prepareWallBuildSource } from "./wall-build-source";
import { useWallBuild } from "./wall-build-store";
import { ColorField } from "./value-fields";

const PREVIEW_FPS = 30;
/** Largest preview side, in device pixels: the frames are drawn reduced, as the Live preview draws them. */
const PREVIEW_SIDE = 960;

type Master = Omit<FrameInput, "frame" | "fps">;

function useMaster(): Master | null {
  const project = useApp((s) => s.project);
  const mapping = useApp((s) => s.mapping);
  if (!project || !mapping || mapping.screens.length === 0) return null;
  return {
    width: mapping.master.width,
    height: mapping.master.height,
    screens: mapping.screens.map((s) => ({ id: s.screenId, name: s.name, x: s.masterRect.x, y: s.masterRect.y, width: s.masterRect.width, height: s.masterRect.height })),
    context: { project, mapping },
  };
}

/** One still of the master canvas, drawn by `paint` at a reduced scale. Redrawn when the logo decodes. */
function Still({ label, master, kit, paint, testId }: { label: string; master: Master; kit: BrandKit; paint(ctx: CanvasRenderingContext2D, scale: number): Promise<void> | void; testId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => onBrandLogoReady(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const scale = Math.min(1, PREVIEW_SIDE / Math.max(master.width, master.height));
    canvas.width = Math.max(1, Math.round(master.width * scale));
    canvas.height = Math.max(1, Math.round(master.height * scale));
    const ctx = canvas.getContext("2d", { alpha: false });
    if (ctx) void Promise.resolve(paint(ctx, scale)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paint reads master and kit.
  }, [master, kit, tick]);
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
      <canvas ref={ref} className="h-auto max-h-[38vh] w-full rounded border border-border bg-black object-contain" style={{ aspectRatio: `${master.width} / ${master.height}` }} data-testid={testId} />
    </figure>
  );
}

function Previews({ kit }: { kit: BrandKit }) {
  const master = useMaster();
  const wallBuild = useWallBuild((s) => s.settings);
  if (!master) return <p className="text-xs text-muted-foreground">Add a screen in Mapping to see the brand on the test card and Wall Build.</p>;
  const brand = isBranded(kit) ? kit : null;
  return (
    <div className="grid gap-4">
      <Still
        label="Test card, identification"
        master={master}
        kit={kit}
        testId="brand-preview-card"
        paint={async (ctx, scale) => {
          await prepareCalibrationSource();
          if (brand) await prepareBrandLogo(brand.logo);
          createCalibrationSource({ mode: "identification", logo: "center", brand }).draw(ctx, { ...master, frame: 0, fps: PREVIEW_FPS }, { scale, fontFamily: "sans-serif" });
        }}
      />
      <Still
        label="Wall Build, finished wall"
        master={master}
        kit={kit}
        testId="brand-preview-wall"
        paint={async (ctx, scale) => {
          await prepareWallBuildSource();
          const { drawWallBuild } = await import("./wall-build-draw");
          if (brand) await prepareBrandLogo(brand.logo);
          // After the last worker leaves and the logo has appeared: build time, the exit second, the finale.
          const frame = Math.ceil(((wallBuild.buildSeconds + 1) * TICKS_PER_SECOND + FINALE_TICKS) * PREVIEW_FPS / TICKS_PER_SECOND);
          drawWallBuild(ctx, { ...master, frame, fps: PREVIEW_FPS }, scale, wallBuild, brand, brand ? brandLogoRaster(brand.logo) : null);
        }}
      />
    </div>
  );
}

function LogoField({ kit }: { kit: BrandKit }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      updateBrandKit({ logo: await logoFromFile(file) });
    } catch (e) {
      setError(e instanceof BrandLogoError ? e.message : "This image can't be used.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-20 items-center justify-center rounded border border-dashed border-border bg-[repeating-conic-gradient(#222_0_25%,#2c2c2c_0_50%)] bg-[length:12px_12px] p-2">
        {kit.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data URL, nothing to optimise.
          <img src={kit.logo.src} alt={kit.name ? `${kit.name} logo` : "Brand logo"} className="max-h-full max-w-full object-contain" data-testid="brand-logo-thumb" />
        ) : (
          <span className="text-xs text-muted-foreground">No logo: the Playground card is used</span>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => void pick(e.currentTarget.files?.[0])} data-testid="brand-logo-input" />
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="h-7 flex-1 rounded text-xs" disabled={busy} onClick={() => input.current?.click()}>
          <ImageUp className="size-3.5" /> {kit.logo ? "Replace logo" : "Pick logo"}
        </Button>
        {kit.logo && (
          <Button variant="ghost" size="sm" className="h-7 rounded px-2 text-xs" aria-label="Remove logo" onClick={() => updateBrandKit({ logo: null })}>
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>
      {kit.logo && <p className="text-[11px] text-muted-foreground tabular-nums">{kit.logo.width} × {kit.logo.height} px PNG, saved in the project</p>}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}

/** The brand kit: name, colours and logo. Applied to the test card and Wall Build while a logo is set. */
export default function BrandPanel() {
  const kit = useBrandKit();
  const nameId = useId();
  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_288px]" data-testid="brand-panel">
      <main className="min-h-0 overflow-auto bg-stage p-4">
        <Previews kit={kit} />
      </main>
      <aside className="min-h-0 border-l border-border bg-panel" aria-label="Brand kit">
        <ScrollArea className="h-full">
          <Section title="Brand kit">
            <div className="flex flex-col gap-1">
              <Label htmlFor={nameId} className="text-xs font-normal text-muted-foreground">Client or event name</Label>
              <Input id={nameId} value={kit.name} maxLength={MAX_BRAND_NAME} placeholder="Client name" className="h-7 rounded px-2 text-xs md:text-xs" onChange={(e) => updateBrandKit({ name: e.currentTarget.value })} data-testid="brand-name" />
            </div>
            <LogoField kit={kit} />
            <div className="flex gap-2">
              <ColorField label="Primary" value={kit.primary} stacked testId="brand-primary" onChange={(primary) => updateBrandKit({ primary })} />
              <ColorField label="Accent" value={kit.accent} stacked testId="brand-accent" onChange={(accent) => updateBrandKit({ accent })} />
            </div>
          </Section>
          <Section title="Where it shows">
            <p className="text-xs text-muted-foreground">
              Test card: the logo on a primary plate with an accent strip, centred on the largest screen. Reference colours, grid and labels stay exact.
            </p>
            <p className="text-xs text-muted-foreground">
              Wall Build: cabinets in the primary colour, crews in the accent, then the logo appears on each finished wall. Keep a hold of 2 s or more so the last wall shows it.
            </p>
            {!kit.logo && <p className="text-xs text-warn">Pick a logo to apply the brand.</p>}
          </Section>
        </ScrollArea>
      </aside>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef } from "react";
import { ArrowRight, FileUp, Plus, Trash2 } from "lucide-react";
import { saveMedia } from "@/components/shell/guided-led/media-store";
import type { CabinetProfile } from "@/domain/model";
import { formatUm, GUIDED_MODULE_ID, GUIDED_MODULE_VERSION, buildGuidedProject, OUTPUT_CHOICES, readDrawing, type DrawingPage } from "@/engines/guided-led";
import * as ops from "@/engines/project-ops";
import { opContext, useApp } from "@/state/store";
import { useCabinet } from "./use-cabinet";
import { Card, Note, Pill, Stepper } from "./parts";
import { addScreen, MAX_CABINETS_PER_SIDE, MAX_POCKET_SCREENS, nameProblems, planPocket, pocketRecord, screensFromProposal, stageBoxes, drawingComplete, type PocketScreen } from "./pocket-plan";
import { metres } from "./pocket-ui";
import { usePocket, type PocketDrawing } from "./session";

/** Sends the operator forward. Sticks to the bottom on a phone so the next step is always under the thumb. */
function Next({ label, disabled, onClick, hint }: { label: string; disabled?: boolean; onClick(): void; hint?: string | null }) {
  return (
    <div className="pocket-next sticky bottom-0 -mx-4 mt-auto flex flex-col gap-2 bg-gradient-to-t from-[var(--p-bg)] via-[var(--p-bg)]/85 to-transparent px-4 pt-6 pb-[max(16px,env(safe-area-inset-bottom))] lg:static lg:mx-0 lg:bg-none lg:px-0 lg:pt-2">
      {hint && <Note tone="warn">{hint}</Note>}
      <Pill solid className="w-full lg:w-auto lg:self-start" disabled={disabled} onClick={onClick}>
        {label}
        <ArrowRight size={18} />
      </Pill>
    </div>
  );
}

function Problems() {
  const error = usePocket((s) => s.error);
  const busy = usePocket((s) => s.busy);
  return (
    <>
      {busy && <Note live>{busy}</Note>}
      {error && <Note tone="bad" live>{error}</Note>}
    </>
  );
}

async function openDrawing(file: File): Promise<PocketDrawing> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (isPdf) {
    const { readPdf } = await import("@/components/shell/guided-led/pdf-reader");
    const pdf = await readPdf(new Uint8Array(await file.arrayBuffer()));
    try {
      const canvas = document.createElement("canvas");
      await pdf.render(canvas, Math.min(2, 1600 / pdf.page.width));
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      if (!blob) throw new Error("This device couldn't show the PDF.");
      const proposal = readDrawing(pdf.page);
      const notes = [...(pdf.pageCount > 1 ? [`Only the first of ${pdf.pageCount} pages is read.`] : []), ...proposal.notes];
      if (proposal.screens.length && !drawingComplete(proposal)) notes.push("Some sizes or gaps aren't on the drawing. Sizes start at one cabinet and missing gaps at 0: check each screen on the next step.");
      return { url: URL.createObjectURL(blob), page: pdf.page, fileName: file.name, proposal, notes };
    } finally {
      await pdf.destroy();
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => {
    URL.revokeObjectURL(url);
    throw new Error("This image can't be opened. Use a PDF, PNG or JPEG.");
  });
  const page: DrawingPage = { kind: "raster", width: img.naturalWidth, height: img.naturalHeight, texts: [], rects: [] };
  return { url, page, fileName: file.name, proposal: { screens: [], gaps: [] }, notes: ["An image can't be read automatically. Set the screens up by hand on the next step."] };
}

function DrawingPreview({ drawing }: { drawing: PocketDrawing }) {
  return (
    <div className="relative overflow-hidden rounded-xl bg-white">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
      <img src={drawing.url} alt={`Drawing: ${drawing.fileName}`} className="block h-auto w-full" />
      {drawing.proposal.screens.map((s) => (
        <span
          key={s.key}
          className="pocket-screen-box absolute"
          style={{ left: `${(s.rect.x / drawing.page.width) * 100}%`, top: `${(s.rect.y / drawing.page.height) * 100}%`, width: `${(s.rect.width / drawing.page.width) * 100}%`, height: `${(s.rect.height / drawing.page.height) * 100}%` }}
        />
      ))}
    </div>
  );
}

export function DrawingStep() {
  const drawing = usePocket((s) => s.drawing);
  const busy = usePocket((s) => s.busy);
  const { cabinet } = useCabinet();
  const input = useRef<HTMLInputElement>(null);

  const choose = async (file: File) => {
    const ok = file.type === "application/pdf" || /\.pdf$/i.test(file.name) || /^image\/(png|jpeg)$/.test(file.type);
    const s = usePocket.getState();
    if (!ok) return s.set({ error: "Choose a PDF, PNG or JPEG drawing." });
    s.set({ busy: "Reading the drawing…", error: null });
    try {
      const d = await openDrawing(file);
      const old = usePocket.getState().drawing;
      if (old) URL.revokeObjectURL(old.url);
      const screens = cabinet && d.proposal.screens.length ? screensFromProposal(d.proposal, cabinet) : usePocket.getState().screens;
      usePocket.getState().set({ drawing: d, screens, edited: false });
      const id = useApp.getState().project?.id;
      if (id) await saveMedia(id, "drawing", { name: file.name, type: file.type || "application/octet-stream", bytes: file, savedAt: new Date().toISOString() });
    } catch (e) {
      usePocket.getState().set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      usePocket.getState().set({ busy: null });
    }
  };

  const found = drawing?.proposal.screens.length ?? 0;
  return (
    <>
      <p className="pocket-muted text-base leading-snug">A PDF of the stage drawing finds the screens and their sizes. No drawing? Set the screens up by hand.</p>
      <input ref={input} type="file" accept="application/pdf,.pdf,image/png,image/jpeg" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
      {drawing ? (
        <Card className="flex flex-col gap-3">
          <DrawingPreview drawing={drawing} />
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-sm">{drawing.fileName}</span>
            <span className={found ? "pocket-tone-ok shrink-0 text-sm" : "pocket-muted shrink-0 text-sm"}>{found ? `${found} ${found === 1 ? "screen" : "screens"} found` : "No screens found"}</span>
          </div>
          {drawing.notes.map((n) => <Note key={n}>{n}</Note>)}
          <Pill size="sm" className="self-start" disabled={!!busy} onClick={() => input.current?.click()}>
            <FileUp size={16} />
            Another drawing
          </Pill>
        </Card>
      ) : (
        <button type="button" disabled={!!busy} onClick={() => input.current?.click()} className="pocket-card flex min-h-44 w-full flex-col items-center justify-center gap-3 border-dashed px-6 text-center transition-colors hover:bg-[var(--p-card-strong)]">
          <FileUp size={28} />
          <span className="text-base font-medium">Choose a PDF or image</span>
          <span className="pocket-muted text-sm">Stage elevation, one page</span>
        </button>
      )}
      <Problems />
      <Next label={found ? "Check the LED setup" : drawing ? "Set up by hand" : "Skip, set up by hand"} disabled={!!busy} onClick={() => usePocket.getState().set({ step: "setup", error: null })} />
    </>
  );
}

function pitchText(c: CabinetProfile): string {
  return `Pitch ${(c.nominalPitchUm / 1000).toFixed(2).replace(/0$/, "")} mm · ${c.pixelsX}×${c.pixelsY} px · ${formatUm(c.widthUm)}×${formatUm(c.heightUm)}`;
}

function ScreenCard({ screen, cabinet, index, removable }: { screen: PocketScreen; cabinet: CabinetProfile; index: number; removable: boolean }) {
  const update = (patch: Partial<PocketScreen>) => {
    const s = usePocket.getState();
    s.set({ screens: s.screens.map((x) => (x.key === screen.key ? { ...x, ...patch } : x)), edited: s.edited || "columns" in patch || "rows" in patch });
  };
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <input className="pocket-field min-h-11 flex-1 rounded-full font-medium" aria-label={`Name of screen ${index + 1}`} value={screen.name} maxLength={60} onChange={(e) => update({ name: e.target.value })} />
        {removable && (
          <button type="button" className="pocket-icon-btn" aria-label={`Remove ${screen.name}`} onClick={() => usePocket.getState().set({ screens: usePocket.getState().screens.filter((x) => x.key !== screen.key) })}>
            <Trash2 size={18} />
          </button>
        )}
      </div>
      {/* Side by side from 360 pt; stacked on narrower phones so three-digit counts keep room to show. */}
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] min-[360px]:items-end min-[360px]:gap-1">
        <Stepper label="Columns" value={screen.columns} max={MAX_CABINETS_PER_SIDE} onChange={(v) => update({ columns: v })} />
        <span className="pocket-muted hidden pb-2.5 text-base min-[360px]:block" aria-hidden="true">×</span>
        <Stepper label="Rows" value={screen.rows} max={MAX_CABINETS_PER_SIDE} onChange={(v) => update({ rows: v })} />
      </div>
      <p className="pocket-muted text-sm tabular-nums">
        {screen.columns * cabinet.pixelsX} × {screen.rows * cabinet.pixelsY} px · {metres(screen.columns * cabinet.widthUm)} × {metres(screen.rows * cabinet.heightUm)}
      </p>
    </Card>
  );
}

export function SetupStep() {
  const screens = usePocket((s) => s.screens);
  const drawing = usePocket((s) => s.drawing);
  const edited = usePocket((s) => s.edited);
  const { options, cabinet } = useCabinet();

  useEffect(() => {
    if (usePocket.getState().screens.length === 0) usePocket.getState().set({ screens: addScreen([]) });
  }, []);

  const groups = useMemo(() => {
    const out = new Map<string, typeof options>();
    for (const o of options) out.set(o.group, [...(out.get(o.group) ?? []), o]);
    return [...out.entries()];
  }, [options]);

  const pickCabinet = (id: string) => {
    const next = options.find((o) => o.cabinet.id === id)?.cabinet;
    const s = usePocket.getState();
    // Counts read from the drawing follow the cabinet until the operator changes one by hand.
    const screensNow = next && drawing?.proposal.screens.length && !edited ? screensFromProposal(drawing.proposal, next).map((x, i) => ({ ...x, name: s.screens[i]?.name ?? x.name })) : s.screens;
    s.set({ cabinetId: id, screens: screensNow });
  };

  const problems = nameProblems(screens);
  return (
    <>
      <label className="flex flex-col gap-2">
        <span className="pocket-muted text-sm">Cabinet</span>
        <select className="pocket-field" value={cabinet?.id ?? ""} onChange={(e) => pickCabinet(e.target.value)}>
          {groups.map(([group, list]) => (
            <optgroup key={group} label={group}>
              {list.map((o) => (
                <option key={o.cabinet.id} value={o.cabinet.id}>
                  {o.cabinet.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {cabinet && <span className="pocket-muted text-xs">{pitchText(cabinet)}. Pitch is nominal; pixels come from the cabinet count.</span>}
      </label>
      {cabinet && screens.map((s, i) => <ScreenCard key={s.key} screen={s} cabinet={cabinet} index={i} removable={screens.length > 1} />)}
      {screens.length < MAX_POCKET_SCREENS && (
        <Pill size="sm" className="self-start" onClick={() => usePocket.getState().set({ screens: addScreen(usePocket.getState().screens) })}>
          <Plus size={16} />
          Add screen
        </Pill>
      )}
      <Problems />
      <Next label="Review" disabled={!cabinet || screens.length === 0 || problems.length > 0} hint={problems[0]} onClick={() => usePocket.getState().set({ step: "review", error: null })} />
    </>
  );
}

/** The stage seen from the audience: screens left to right with their gaps, tops measured down from the highest. */
function StageSketch({ screens, cabinet }: { screens: readonly PocketScreen[]; cabinet: CabinetProfile }) {
  // Drawn in millimetres: browsers cap font sizes at 10 000 px, which micrometres would pass.
  const boxes = stageBoxes(screens, cabinet).map((b) => ({ ...b, x: b.x / 1000, y: b.y / 1000, w: b.w / 1000, h: b.h / 1000 }));
  const width = Math.max(1, ...boxes.map((b) => b.x + b.w));
  const height = Math.max(1, ...boxes.map((b) => b.y + b.h));
  const pad = width * 0.04;
  return (
    <svg viewBox={`${-pad} ${-pad} ${width + pad * 2} ${height + pad * 2}`} className="block h-auto max-h-56 w-full" role="img" aria-label="Stage sketch">
      {boxes.map((b) => (
        <g key={b.key}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={width * 0.004} strokeWidth={width * 0.003} style={{ fill: "color-mix(in srgb, var(--p-accent) 28%, transparent)", stroke: "var(--p-line-strong)" }} />
          {/* Long names shrink to fit their box: a glyph averages about 0.6 em wide. */}
          <text x={b.x + b.w / 2} y={b.y + b.h / 2} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(b.h * 0.2, b.w * 0.13, (b.w * 0.86) / (Math.max(1, b.name.length) * 0.6))} fontWeight={600} style={{ fill: "var(--p-fg)" }}>
            {b.name}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function ReviewStep() {
  const screens = usePocket((s) => s.screens);
  const choiceId = usePocket((s) => s.outputChoiceId);
  const busy = usePocket((s) => s.busy);
  const drawing = usePocket((s) => s.drawing);
  const project = useApp((s) => s.project);
  const { cabinet } = useCabinet();
  const choices = OUTPUT_CHOICES.filter((c) => c.size);
  const choice = choices.find((c) => c.id === choiceId) ?? choices[0];
  const plan = planPocket(screens, cabinet, choice.size);
  const existing = project?.physical.screens.length ?? 0;

  const make = () => {
    if (!plan.ok || !cabinet || !choice.size) return;
    const s = usePocket.getState();
    s.set({ busy: "Making the test cards…", error: null });
    try {
      const record = pocketRecord(screens, cabinet, { choiceId: choice.id, count: plan.outputs }, drawing ? { fileName: drawing.fileName, kind: drawing.page.kind, width: drawing.page.width, height: drawing.page.height } : null);
      useApp.getState().edit((p) => {
        const b = buildGuidedProject(p, plan.sized, { ...choice.size!, count: plan.outputs }, opContext);
        if (!b.ready) throw new Error(b.blocking[0]);
        return ops.setModuleData(b.project, GUIDED_MODULE_ID, GUIDED_MODULE_VERSION, record);
      });
      s.set({ step: "cards" });
    } catch (e) {
      s.set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      usePocket.getState().set({ busy: null });
    }
  };

  return (
    <>
      {cabinet && screens.length > 0 && (
        <Card>
          <StageSketch screens={screens} cabinet={cabinet} />
        </Card>
      )}
      <label className="flex flex-col gap-2">
        <span className="pocket-muted text-sm">Sent as</span>
        <select className="pocket-field" value={choice.id} onChange={(e) => usePocket.getState().set({ outputChoiceId: e.target.value })}>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.kind === "generic" ? c.label : `${c.label} · ${c.size!.width}×${c.size!.height}`}
            </option>
          ))}
        </select>
        {!choice.checked && <span className="pocket-muted text-xs">Processor values from the catalog, not yet checked against the manufacturer&apos;s sheet.</span>}
      </label>
      {plan.ok && cabinet ? (
        <Card className="flex flex-col divide-y divide-[var(--p-line)] p-0">
          {plan.sized.map((s) => (
            <div key={s.key} className="flex items-baseline justify-between gap-3 px-4 py-3">
              <span className="min-w-0 truncate font-medium">{s.name}</span>
              <span className="pocket-muted shrink-0 text-sm tabular-nums">
                {s.columns}×{s.rows} · {s.widthPx}×{s.heightPx} px
              </span>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-3 px-4 py-3">
            <span className="font-medium">Outputs</span>
            <span className="shrink-0 text-sm tabular-nums">
              {plan.outputs} × {choice.size!.width}×{choice.size!.height}
            </span>
          </div>
        </Card>
      ) : (
        !plan.ok && plan.problems.map((p) => <Note key={p} tone="bad">{p}</Note>)
      )}
      {existing > 0 && plan.ok && <Note tone="warn">This replaces the project&apos;s {existing} {existing === 1 ? "screen" : "screens"} and their outputs.</Note>}
      <Problems />
      <Next label="Make test cards" disabled={!plan.ok || !!busy} onClick={make} />
    </>
  );
}

"use client";

import { appRoute } from "@/lib/app-routes";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Plus, X } from "lucide-react";
import { useCabinetOptions } from "@/components/workspace/cabinet-options";
import { GUIDED_MODULE_ID, parseGuidedRecord } from "@/engines/guided-led";
import { readModuleData } from "@/modules/module-data";
import { useApp } from "@/state/store";
import { Card, Glow, Headline, Note, Pill, Progress, ThemeSwitch } from "./parts";
import { screensFromRecord } from "./pocket-plan";
import { POCKET_STEPS, resolveTheme, stepIndex, visualViewportBox, type StepId, type ThemePref } from "./pocket-ui";
import { readTheme, usePocket, writeTheme } from "./session";
import { DrawingStep, ReviewStep, SetupStep } from "./steps";
import { ResultStep } from "./result";

function subscribeScheme(onChange: () => void): () => void {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function useTheme(): { pref: ThemePref; resolved: "dark" | "light"; setPref(p: ThemePref): void } {
  const pref = usePocket((s) => s.theme);
  const systemDark = useSyncExternalStore(subscribeScheme, () => window.matchMedia("(prefers-color-scheme: dark)").matches, () => true);
  useEffect(() => {
    usePocket.setState({ theme: readTheme() });
  }, []);
  return {
    pref,
    resolved: resolveTheme(pref, systemDark),
    setPref: (p) => {
      writeTheme(p);
      usePocket.setState({ theme: p });
    },
  };
}

/**
 * Keeps the Pocket root on the visible part of the screen while the keyboard is open, and marks the root once it has
 * scrolled so the sticky header can take a backdrop. Writes to the DOM directly: no React state per scroll frame.
 */
function useViewportFit(root: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = root.current;
    const vv = window.visualViewport;
    if (!el) return;
    const fit = () => {
      if (!vv) return;
      const box = visualViewportBox(vv, window.innerHeight);
      el.style.setProperty("--pocket-vv-top", `${box.top}px`);
      el.style.setProperty("--pocket-vv-height", `${box.height}px`);
      el.toggleAttribute("data-keyboard", box.keyboard);
    };
    const scrolled = () => el.toggleAttribute("data-scrolled", el.scrollTop > 4);
    fit();
    scrolled();
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    el.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
      el.removeEventListener("scroll", scrolled);
    };
  }, [root]);
}

export function PocketApp() {
  const status = useApp((s) => s.status);
  const startupError = useApp((s) => s.startupError);
  const view = usePocket((s) => s.view);
  const accent = usePocket((s) => s.accent);
  const theme = useTheme();
  const root = useRef<HTMLDivElement>(null);
  useViewportFit(root);

  useEffect(() => void useApp.getState().init(), []);

  return (
    <div ref={root} className="pocket" data-theme={theme.resolved} data-testid="pixel-pocket">
      <Glow accent={accent} calm={view === "flow"} />
      <div className="relative z-10 flex min-h-full flex-col">
        {status === "failed" ? (
          <main className="pocket-safe pocket-safe-top mx-auto w-full max-w-xl py-10">
            <Headline lines={["Storage", "Unavailable"]} />
            <Note tone="bad">{startupError}</Note>
          </main>
        ) : status === "loading" ? (
          <main className="pocket-safe pocket-safe-top mx-auto w-full max-w-xl py-10" aria-busy="true">
            <Headline lines={["Pixel", "Pocket"]} />
          </main>
        ) : view === "home" ? (
          <Home theme={theme.pref} onTheme={theme.setPref} />
        ) : view === "new" ? (
          <NewProject />
        ) : (
          <Flow />
        )}
      </div>
    </div>
  );
}

/** Sticks to the top on a phone, so back and close stay under the thumb while the keyboard is open. */
function TopBar({ left, right, children }: { left?: React.ReactNode; right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="pocket-topbar sticky top-0 z-20 lg:static">
      <header className="pocket-safe pocket-safe-top mx-auto flex min-h-14 w-full max-w-5xl items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">{left}</div>
        <div className="flex shrink-0 items-center gap-2">{right}</div>
      </header>
      {children}
    </div>
  );
}

function Wordmark() {
  return (
    <a href={appRoute("lab")} title="Back to Pixel Lab" className="flex min-h-11 items-center gap-2 text-sm font-semibold tracking-tight">
      <span aria-hidden="true" className="grid size-5 grid-cols-2 gap-px overflow-hidden rounded-[5px]">
        <span className="bg-[var(--p-fg)]" />
        <span className="bg-[var(--p-accent)]" />
        <span className="bg-[var(--p-accent)] opacity-60" />
        <span className="bg-[var(--p-fg)] opacity-60" />
      </span>
      Pixel Pocket
    </a>
  );
}

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Home({ theme, onTheme }: { theme: ThemePref; onTheme(p: ThemePref): void }) {
  const projects = useApp((s) => s.projects);
  const recent = useMemo(() => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6), [projects]);
  const options = useCabinetOptions();
  const [error, setError] = useState<string | null>(null);

  const open = async (id: string) => {
    setError(null);
    try {
      await useApp.getState().openProject(id);
      const p = useApp.getState().project!;
      const record = readModuleData(p, GUIDED_MODULE_ID, parseGuidedRecord);
      const cabinet = record ? options.find((o) => o.cabinet.id === (record.cabinetIds["*"] ?? Object.values(record.cabinetIds)[0]))?.cabinet : undefined;
      const screens = record && cabinet ? screensFromRecord(record, cabinet) : null;
      const step: StepId = p.physical.screens.length > 0 ? "cards" : screens?.length ? "setup" : "drawing";
      usePocket.getState().reset({ view: "flow", step, name: p.meta.name, screens: screens ?? [], cabinetId: cabinet?.id ?? null, outputChoiceId: record?.outputChoice ?? "generic-1080" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <TopBar left={<Wordmark />} right={<ThemeSwitch value={theme} onChange={onTheme} />} />
      <main className="pocket-safe pocket-safe-bottom mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 pt-8 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-16 lg:pt-20">
        <section className="flex flex-col gap-6">
          <Headline lines={["Test", "Ready"]} />
          <p className="pocket-muted max-w-sm text-base leading-snug">From the stage drawing to test cards, calibration and a branded build video, in two minutes.</p>
          <div>
            <Pill solid onClick={() => usePocket.getState().reset({ view: "new" })}>
              <Plus size={18} />
              New project
            </Pill>
          </div>
        </section>
        <section aria-label="Recent projects" className="flex flex-col gap-3">
          <h2 className="pocket-muted text-xs font-medium tracking-[0.12em] uppercase">Recent</h2>
          {error && <Note tone="bad" live>{error}</Note>}
          {recent.length === 0 ? (
            <Card className="pocket-muted text-sm">No projects yet. Start one and it shows up here.</Card>
          ) : (
            <ul className="flex flex-col gap-2">
              {recent.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => void open(p.id)} className="pocket-card flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--p-card-strong)]">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.name}</span>
                      <span className="pocket-muted block truncate text-sm">
                        {p.screenCount === 0 ? "No screens yet" : `${p.screenCount} ${p.screenCount === 1 ? "screen" : "screens"}`}
                        {p.client ? ` · ${p.client}` : ""} · {when(p.updatedAt)}
                      </span>
                    </span>
                    <ChevronRight size={18} className="pocket-muted shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}

function NewProject() {
  const name = usePocket((s) => s.name);
  const busy = usePocket((s) => s.busy);
  const error = usePocket((s) => s.error);
  const start = async () => {
    const s = usePocket.getState();
    s.set({ busy: "Creating…", error: null });
    try {
      await useApp.getState().newProject({ name: s.name.trim() || "New LED project" });
      s.set({ view: "flow", step: "drawing", name: useApp.getState().project!.meta.name });
    } catch (e) {
      s.set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      usePocket.getState().set({ busy: null });
    }
  };
  return (
    <>
      <TopBar
        left={
          <button type="button" className="pocket-icon-btn" aria-label="Back to home" onClick={() => usePocket.getState().set({ view: "home" })}>
            <ArrowLeft size={20} />
          </button>
        }
      />
      <main className="pocket-safe pocket-safe-bottom mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 pt-6 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-16 lg:pt-20">
        <Headline lines={["New", "Project"]} />
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="pocket-muted text-sm">Project or event name</span>
            <input className="pocket-field" value={name} autoFocus placeholder="Plenary hall, day 1" maxLength={120} onChange={(e) => usePocket.getState().set({ name: e.target.value })} />
          </label>
          {error && <Note tone="bad" live>{error}</Note>}
          <div>
            <Pill solid type="submit" disabled={!!busy}>
              Start
              <ArrowRight size={18} />
            </Pill>
          </div>
        </form>
      </main>
    </>
  );
}

function Flow() {
  const step = usePocket((s) => s.step);
  const name = usePocket((s) => s.name);
  const index = stepIndex(step);
  // Each step starts at the top, like a new screen.
  useEffect(() => {
    document.querySelector("[data-testid=pixel-pocket]")?.scrollTo({ top: 0 });
  }, [step]);
  const back = () => {
    const s = usePocket.getState();
    if (index === 0) s.set({ view: "home" });
    else s.set({ step: POCKET_STEPS[index - 1].id, error: null });
  };
  return (
    <>
      <TopBar
        left={
          <>
            <button type="button" className="pocket-icon-btn" aria-label={index === 0 ? "Back to home" : `Back to ${POCKET_STEPS[index - 1].label}`} onClick={back}>
              <ArrowLeft size={20} />
            </button>
            <span className="pocket-muted min-w-0 truncate text-sm">{name}</span>
          </>
        }
        right={
          <>
            <span className="pocket-muted text-sm tabular-nums" aria-hidden="true">
              {index + 1}/{POCKET_STEPS.length}
            </span>
            <button type="button" className="pocket-icon-btn" aria-label="Close and go home" onClick={() => usePocket.getState().set({ view: "home" })}>
              <X size={20} />
            </button>
          </>
        }
      >
        <div className="pocket-safe mx-auto w-full max-w-5xl pb-2 lg:pb-0">
          <Progress current={index} />
        </div>
      </TopBar>
      <main className="pocket-safe pocket-safe-bottom mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 pt-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-16 lg:pt-14">
        <div className="lg:sticky lg:top-6">
          <Headline lines={POCKET_STEPS[index].title} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {step === "drawing" && <DrawingStep />}
          {step === "setup" && <SetupStep />}
          {step === "review" && <ReviewStep />}
          {step === "cards" && <ResultStep />}
        </div>
      </main>
    </>
  );
}

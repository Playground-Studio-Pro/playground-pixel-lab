"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Minus, Monitor, Moon, Plus, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { glowColors, POCKET_STEPS, type ThemePref } from "./pocket-ui";

export function Glow({ accent, calm }: { accent: string; calm?: boolean }) {
  const [g1, g2, g3] = glowColors(accent);
  return (
    <div className="pocket-glow" aria-hidden="true" data-calm={calm ? "true" : undefined} style={{ ["--g1" as string]: g1, ["--g2" as string]: g2, ["--g3" as string]: g3 }}>
      <span />
      <span />
      <span />
    </div>
  );
}

export function Headline({ lines, as: Tag = "h1", className }: { lines: readonly [string, string]; as?: "h1" | "h2"; className?: string }) {
  return (
    <Tag className={cn("pocket-headline", className)}>
      <span className="block">{lines[0]}</span>
      <span className="block">{lines[1]}</span>
    </Tag>
  );
}

export function Pill({ solid, size, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { solid?: boolean; size?: "sm" }) {
  return (
    <button type="button" {...rest} data-solid={solid ? "true" : undefined} data-size={size} className={cn("pocket-pill", className)}>
      {children}
    </button>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn("pocket-card p-4", className)}>
      {children}
    </div>
  );
}

export function Progress({ current }: { current: number }) {
  return (
    <div className="pocket-progress w-full" role="progressbar" aria-valuemin={1} aria-valuemax={POCKET_STEPS.length} aria-valuenow={current + 1} aria-label={`Step ${current + 1} of ${POCKET_STEPS.length}: ${POCKET_STEPS[current].label}`}>
      {POCKET_STEPS.map((s, i) => (
        <span key={s.id} data-on={i <= current ? "true" : undefined} />
      ))}
    </div>
  );
}

export function Note({ tone = "info", children, live }: { tone?: "info" | "ok" | "warn" | "bad"; children: ReactNode; live?: boolean }) {
  return (
    <p className={cn("text-sm leading-snug", tone === "info" ? "pocket-muted" : `pocket-tone-${tone}`)} role={live ? (tone === "bad" ? "alert" : "status") : undefined}>
      {children}
    </p>
  );
}

/** A whole-number stepper with 44 pt buttons. */
export function Stepper({ label, value, min = 1, max, onChange }: { label: string; value: number; min?: number; max: number; onChange(v: number): void }) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v))));
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="pocket-muted text-xs">{label}</span>
      <div className="flex items-center justify-between">
        <button type="button" className="pocket-icon-btn shrink-0" data-outline="true" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= min} onClick={() => set(value - 1)}>
          <Minus size={18} />
        </button>
        <input
          className="h-11 w-10 min-w-0 flex-1 bg-transparent text-center text-xl font-semibold tabular-nums outline-none"
          inputMode="numeric"
          aria-label={label}
          value={value}
          onChange={(e) => {
            const n = Number(e.target.value.replace(/\D/g, ""));
            if (Number.isFinite(n) && n > 0) set(n);
          }}
        />
        <button type="button" className="pocket-icon-btn shrink-0" data-outline="true" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => set(value + 1)}>
          <Plus size={18} />
        </button>
      </div>
    </div>
  );
}

const THEME_ICONS: Record<ThemePref, ReactNode> = { dark: <Moon size={18} />, light: <Sun size={18} />, system: <Monitor size={18} /> };
const THEME_LABELS: Record<ThemePref, string> = { dark: "Dark", light: "Light", system: "System" };

export function ThemeSwitch({ value, onChange }: { value: ThemePref; onChange(v: ThemePref): void }) {
  return (
    <div role="radiogroup" aria-label="Theme" className="pocket-card flex gap-0.5 rounded-full p-0.5">
      {(["dark", "light", "system"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={value === t}
          aria-label={THEME_LABELS[t]}
          title={THEME_LABELS[t]}
          onClick={() => onChange(t)}
          className={cn("pocket-icon-btn", value === t && "bg-[var(--p-solid)] text-[var(--p-solid-fg)] hover:bg-[var(--p-solid)]")}
        >
          {THEME_ICONS[t]}
        </button>
      ))}
    </div>
  );
}

"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Readout, Section, SelectField } from "@/components/workspace/fields";
import type { Project } from "@/domain/model";
import type { ResolvedMapping } from "@/engines/mapping";
import { cablingSheetPdf, contentSpecPdf, PORT_CAPACITIES, type CablePath, type SheetFile, type StartCorner } from "@/exports/sheets";

/** Choices offered for the cabling sheet. Loading stays at 80 %: shown on the sheet as an assumption. */
const VOLTS = [230, 120, 208] as const;
const AMPS = [16, 20, 32] as const;
const LOADING_PERCENT = 80;
const capacityItems = PORT_CAPACITIES.map((c) => ({ value: c.id, label: c.label }));
const pathItems = [
  { value: "columns", label: "By columns" },
  { value: "rows", label: "By rows" },
];
const startItems = (["top-left", "top-right", "bottom-left", "bottom-right"] as const).map((s) => ({ value: s, label: `From ${s.replace("-", " ")}` }));

function save(file: SheetFile<unknown>) {
  const blob = new Blob([file.bytes.slice().buffer as ArrayBuffer], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Printable handoff sheets: the content spec for content creators, the cabling sheet for the LED crew. */
export function SheetControls({ project, mapping, fps }: { project: Project; mapping: ResolvedMapping; fps: number }) {
  const [capacityId, setCapacityId] = useState<string>(PORT_CAPACITIES[0].id);
  const [path, setPath] = useState<CablePath>("columns");
  const [start, setStart] = useState<StartCorner>("top-left");
  const [volts, setVolts] = useState<number>(230);
  const [amps, setAmps] = useState<number>(16);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const capacity = PORT_CAPACITIES.find((c) => c.id === capacityId) ?? PORT_CAPACITIES[0];

  const run = (make: () => SheetFile<unknown>) => {
    try {
      const file = make();
      save(file);
      setMessage({ text: `Saved ${file.filename}.`, error: false });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), error: true });
    }
  };

  return (
    <Section title="Handoff sheets">
      <p className="text-xs text-muted-foreground">PDFs to print or send. Every value comes from this project&apos;s mapping.</p>
      <Readout label="Content spec" value={`${mapping.screens.length} screens · ${fps} fps · H.264`} />
      <Button variant="secondary" onClick={() => run(() => contentSpecPdf(project, mapping, { fps, generatedAt: new Date().toISOString() }))} disabled={!mapping.screens.length} data-testid="export-content-spec">
        Content spec PDF
      </Button>
      <SelectField label="Processor port" value={capacityId} items={capacityItems} onChange={setCapacityId} />
      <SelectField label="Cable path" value={path} items={pathItems} onChange={(v) => setPath(v as CablePath)} />
      <SelectField label="Start" value={start} items={startItems} onChange={(v) => setStart(v as StartCorner)} />
      <SelectField label="Voltage" value={String(volts)} items={VOLTS.map((v) => ({ value: String(v), label: `${v} V` }))} onChange={(v) => setVolts(Number(v))} />
      <SelectField label="Circuit" value={String(amps)} items={AMPS.map((a) => ({ value: String(a), label: `${a} A, planned at ${LOADING_PERCENT} %` }))} onChange={(v) => setAmps(Number(v))} />
      <p className="text-xs text-muted-foreground">Power comes only from catalogue cabinets; other cabinets print as unknown.</p>
      <Button
        variant="secondary"
        onClick={() => run(() => cablingSheetPdf(project, mapping, { capacity, path, start, volts, circuitAmps: amps, loadingPercent: LOADING_PERCENT, generatedAt: new Date().toISOString() }))}
        disabled={!mapping.screens.length}
        data-testid="export-cabling-sheet"
      >
        Cabling sheet PDF
      </Button>
      {message && <p className={message.error ? "text-xs text-destructive" : "text-xs text-muted-foreground"} data-testid="sheet-status">{message.text}</p>}
    </Section>
  );
}

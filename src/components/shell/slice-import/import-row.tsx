"use client";

import { useCallback, useId, useState, type ComponentType, type ReactNode } from "react";
import { ScanSearch } from "lucide-react";
import { reportError } from "@/state/actions";
import type { LoadedMap } from "./slice-import-dialog";

type DialogProps = { map: LoadedMap; onClose(): void };

/**
 * The explorer's "Import pixel map" entry: picks an image, then loads the detector and its review dialog on first use,
 * so neither is in the initial bundle.
 */
export function ImportPixelMapRow({ render }: { render(props: { onClick(): void; children: ReactNode }): ReactNode }) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ map: LoadedMap; Dialog: ComponentType<DialogProps> } | null>(null);

  const openPicker = useCallback(() => document.getElementById(inputId)?.click(), [inputId]);

  const pick = async (target: HTMLInputElement) => {
    const file = target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const mod = await import("./slice-import-dialog");
      const map = await mod.loadPixelMap(file);
      setOpen({ map, Dialog: mod.SliceImportDialog });
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
      target.value = "";
    }
  };

  return (
    <>
      {render({
        onClick: openPicker,
        children: (
          <>
            <ScanSearch className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 truncate text-muted-foreground">{busy ? "Reading pixel map…" : "Import pixel map: screens from a PNG"}</span>
          </>
        ),
      })}
      <input id={inputId} type="file" accept="image/png,image/bmp,image/webp" className="hidden" data-testid="import-pixel-map-file" onChange={(e) => void pick(e.currentTarget)} />
      {open && <open.Dialog map={open.map} onClose={() => setOpen(null)} />}
    </>
  );
}

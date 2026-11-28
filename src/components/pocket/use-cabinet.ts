"use client";

import { useCabinetOptions, type CabinetOption } from "@/components/workspace/cabinet-options";
import type { CabinetProfile } from "@/domain/model";
import { usePocket } from "./session";

/** The generic P2.6 500×500 cabinet: the most common rental cabinet, so the first guess is usually right. */
const DEFAULT_CABINET_ID = "500x500-p26";

export function useCabinet(): { options: CabinetOption[]; cabinet: CabinetProfile | null } {
  const options = useCabinetOptions();
  const id = usePocket((s) => s.cabinetId);
  const cabinet = options.find((o) => o.cabinet.id === id)?.cabinet ?? options.find((o) => o.cabinet.id.endsWith(DEFAULT_CABINET_ID))?.cabinet ?? options[0]?.cabinet ?? null;
  return { options, cabinet };
}


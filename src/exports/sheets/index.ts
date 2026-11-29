import type { Project } from "@/domain/model";
import type { ResolvedMapping } from "@/engines/mapping";
import { buildCablingSheet, type CablingOptions, type CablingSheet } from "@/engines/output/cabling";
import { buildContentSpec, type ContentSpecOptions, type ContentSpecSheet, slug } from "@/engines/output/content-spec";
import { renderCablingPdf } from "./cabling-pdf";
import { renderContentSpecPdf } from "./content-spec-pdf";

/**
 * Printable handoff sheets, for any screen that has a project and its mapping: the Output Studio panel today, the
 * Pocket result screen later. Pure: no DOM, no clock (`generatedAt` is passed in). Saving the bytes is the caller's.
 */

export interface SheetFile<S = unknown> {
  readonly sheet: S;
  readonly bytes: Uint8Array;
  readonly filename: string;
  readonly mimeType: "application/pdf";
}

export function contentSpecPdf(project: Project, mapping: ResolvedMapping, options: ContentSpecOptions): SheetFile<ContentSpecSheet> {
  const sheet = buildContentSpec(project, mapping, options);
  return { sheet, bytes: renderContentSpecPdf(sheet), filename: `${slug(project.meta.name)}-content-spec-${sheet.fps}fps.pdf`, mimeType: "application/pdf" };
}

export function cablingSheetPdf(project: Project, mapping: ResolvedMapping, options: CablingOptions): SheetFile<CablingSheet> {
  const sheet = buildCablingSheet(project, mapping, options);
  return { sheet, bytes: renderCablingPdf(sheet), filename: `${slug(project.meta.name)}-cabling-${options.volts}v-${options.circuitAmps}a.pdf`, mimeType: "application/pdf" };
}

export { buildCablingSheet, buildContentSpec, renderCablingPdf, renderContentSpecPdf };
export { PORT_CAPACITIES, type CablePath, type CablingOptions, type CablingSheet, type PortCapacity, type StartCorner } from "@/engines/output/cabling";
export type { ContentSpecOptions, ContentSpecSheet } from "@/engines/output/content-spec";

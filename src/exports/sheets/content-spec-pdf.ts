import type { ContentSpecSheet } from "@/engines/output/content-spec";
import { fitText } from "../pdf";
import { hexColor, INK, MARGIN, MUTED, RULE, SheetWriter, tint, WARN } from "./layout";

const n = (v: number) => v.toLocaleString("en-US");
const FLIP = { none: "", h: "mirrored H", v: "mirrored V", hv: "mirrored H+V" } as const;

interface Box {
  readonly label: string;
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A frame drawn to scale with its rectangles, title above. Returns nothing; draws at (x, y) within w × h. */
function diagram(w: SheetWriter, x: number, y: number, maxW: number, maxH: number, title: string, size: { width: number; height: number }, boxes: readonly Box[]) {
  const page = w.page;
  page.text(x, y + 8, fitText(title, maxW, { size: 8, bold: true }), { size: 8, bold: true, color: INK });
  page.text(x, y + 18, `${n(size.width)} × ${n(size.height)} px`, { size: 7.5, color: MUTED });
  const top = y + 24;
  const availH = maxH - 24;
  if (size.width <= 0 || size.height <= 0) return;
  const scale = Math.min(maxW / size.width, availH / size.height);
  const fw = size.width * scale;
  const fh = size.height * scale;
  page.rect(x, top, fw, fh, { fill: [0.12, 0.13, 0.15] });
  for (const b of boxes) {
    const c = hexColor(b.color);
    const bx = x + b.x * scale;
    const by = top + b.y * scale;
    const bw = b.width * scale;
    const bh = b.height * scale;
    page.rect(bx, by, bw, bh, { fill: tint(c, 0.55), stroke: c, lineWidth: 0.75 });
    if (bw > 24 && bh > 12) {
      page.text(bx + 3, by + 9, fitText(b.label, bw - 6, { size: 6.5, bold: true }), { size: 6.5, bold: true, color: INK });
      if (bh > 22) page.text(bx + 3, by + 17.5, fitText(`${b.x}, ${b.y} · ${b.width} × ${b.height}`, bw - 6, { size: 6 }), { size: 6, color: INK });
    }
  }
  page.rect(x, top, fw, fh, { stroke: RULE, lineWidth: 0.5 });
}

/** The content spec sheet as a PDF: one page for most projects, more when the tables run long. */
export function renderContentSpecPdf(sheet: ContentSpecSheet): Uint8Array {
  const w = new SheetWriter("Content spec", sheet.projectName, sheet.generatedAt);
  const page = w.page;

  // Title block.
  page.text(MARGIN, w.y + 10, "CONTENT SPEC", { size: 8, bold: true, color: MUTED });
  page.text(MARGIN, w.y + 32, fitText(sheet.projectName, w.width - 200, { size: 20, bold: true }), { size: 20, bold: true, color: INK });
  const meta = [sheet.client && `Client: ${sheet.client}`, sheet.venue && `Venue: ${sheet.venue}`, `Revision ${sheet.revision}`, `Generated ${sheet.generatedAt.replace("T", " ").slice(0, 16)} UTC`].filter(Boolean).join("  ·  ");
  page.text(MARGIN + w.width, w.y + 32, fitText(meta, 320, { size: 8 }), { size: 8, color: MUTED, align: "right" });
  w.y += 46;

  const cabinets = sheet.screens.reduce((a, s) => a + s.cabinetCount, 0);
  w.facts([
    ["Master canvas", `${n(sheet.master.width)} × ${n(sheet.master.height)} px`],
    ["Frame rate", `${sheet.fps} fps`],
    ["Codec", "H.264 MP4"],
    ["Screens", `${sheet.screens.length} · ${n(cabinets)} cabinets`],
    ["Outputs", String(sheet.outputs.length)],
  ]);

  w.heading("Screens");
  w.table(
    [
      { header: "Screen", width: 16 },
      { header: "Cabinet", width: 17 },
      { header: "Cabinets", width: 10, align: "right" },
      { header: "Pixels (W × H)", width: 12, align: "right" },
      { header: "Size (mm)", width: 12, align: "right" },
      { header: "Canvas", width: 12 },
      { header: "Master X, Y", width: 10, align: "right" },
      { header: "Turn", width: 9 },
    ],
    sheet.screens.map((s) => [
      s.name,
      s.cabinetName,
      `${s.columns} × ${s.rows} = ${s.cabinetCount}`,
      `${s.widthPx} × ${s.heightPx}`,
      `${s.widthMm} × ${s.heightMm}`,
      s.canvasName,
      `${s.masterX}, ${s.masterY}`,
      [s.rotation ? `${s.rotation}°` : "", FLIP[s.flip]].filter(Boolean).join(", ") || "—",
    ]),
    { rowColors: sheet.screens.map((s) => hexColor(s.color)) },
  );
  for (const u of sheet.unresolved) w.paragraph(`${u.name} is not on this sheet: ${u.reason}.`, { color: WARN });

  // Canvas diagrams: the master and each output, to scale, in rows of up to three.
  w.heading("Master canvas and outputs");
  const frames = [
    { title: "Master canvas", size: sheet.master, boxes: sheet.screens.map((s) => ({ label: s.name, color: s.color, x: s.masterX, y: s.masterY, width: s.widthPx, height: s.heightPx })) },
    ...sheet.outputs.map((o) => ({ title: o.label, size: { width: o.width, height: o.height }, boxes: o.slices.map((s) => ({ label: s.label, color: s.color, x: s.x, y: s.y, width: s.width, height: s.height })) })),
  ];
  const perRow = Math.min(3, frames.length);
  const gap = 14;
  const cellW = (w.width - gap * (perRow - 1)) / perRow;
  const cellH = 150;
  for (let i = 0; i < frames.length; i += perRow) {
    w.ensure(cellH + 8);
    frames.slice(i, i + perRow).forEach((f, k) => diagram(w, MARGIN + k * (cellW + gap), w.y, cellW, cellH, f.title, f.size, f.boxes));
    w.y += cellH + 8;
  }

  w.heading("Slices per output");
  const sliceRows = sheet.outputs.flatMap((o) => o.slices.map((s) => ({ o, s })));
  w.table(
    [
      { header: "Output", width: 18 },
      { header: "Slice", width: 22 },
      { header: "Output X", width: 9, align: "right" },
      { header: "Output Y", width: 9, align: "right" },
      { header: "W", width: 8, align: "right" },
      { header: "H", width: 8, align: "right" },
      { header: "Reads master X, Y", width: 13, align: "right" },
    ],
    sliceRows.map(({ o, s }) => [`${o.label} (${o.width} × ${o.height})`, s.label, String(s.x), String(s.y), String(s.width), String(s.height), `${s.masterX}, ${s.masterY}`]),
    { rowColors: sliceRows.map(({ s }) => hexColor(s.color)) },
  );

  w.heading("Files to deliver");
  w.paragraph(`${sheet.codec}. ${sheet.codecLimits} Name: ${sheet.filePattern}. Replace CONTENT with a short name for the content and N with its length in seconds.`, { color: MUTED });
  w.gap(4);
  w.table(
    [
      { header: "For", width: 20 },
      { header: "Size (px)", width: 11, align: "right" },
      { header: "File name", width: 46 },
      { header: "Note", width: 23 },
    ],
    sheet.files.map((f) => [f.target, `${f.width} × ${f.height}`, f.filename, f.problem ?? ""]),
  );

  w.heading("Notes");
  for (const note of sheet.notes) w.paragraph(`•  ${note}`);
  return w.finish();
}


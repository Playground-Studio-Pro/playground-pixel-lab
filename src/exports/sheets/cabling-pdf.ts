import { cabinetLabel, type CablingSheet, type ScreenCabling } from "@/engines/output/cabling";
import { formatMm } from "@/domain/units";
import { fitText, type Rgb } from "../pdf";
import { INK, MARGIN, MUTED, RULE, SheetWriter, tint, WARN } from "./layout";

const n = (v: number) => v.toLocaleString("en-US");
/** Milli-units to units with integer arithmetic: 190 000 mW to "190", 826 087 mA… to "826.087". */
const milli = (v: number | null, unit: string) => (v === null ? "unknown" : `${formatMm(v)} ${unit}`);
const PATH = { columns: "by columns", rows: "by rows" } as const;

/** Port colours, cycled. Chosen to stay apart in print and for common colour-vision deficiencies. */
const PORT_COLORS: readonly Rgb[] = [
  [0.0, 0.45, 0.7],
  [0.84, 0.37, 0.0],
  [0.0, 0.62, 0.45],
  [0.8, 0.47, 0.65],
  [0.34, 0.71, 0.91],
  [0.9, 0.62, 0.0],
  [0.35, 0.35, 0.35],
  [0.6, 0.2, 0.2],
];
export const portColor = (port: number) => PORT_COLORS[(port - 1) % PORT_COLORS.length];

function cablingDiagram(w: SheetWriter, s: ScreenCabling, x: number, y: number, maxW: number, maxH: number) {
  const page = w.page;
  const cell = Math.min(maxW / s.columns, maxH / s.rows, 46);
  const gw = cell * s.columns;
  const gh = cell * s.rows;
  const owner = new Map<string, number>();
  for (const p of s.ports) for (const c of p.cabinets) owner.set(`${c.column},${c.row}`, p.port);
  for (let r = 0; r < s.rows; r++)
    for (let c = 0; c < s.columns; c++) {
      const port = owner.get(`${c},${r}`);
      page.rect(x + c * cell, y + r * cell, cell, cell, { fill: port ? tint(portColor(port), 0.78) : [0.96, 0.96, 0.96], stroke: RULE, lineWidth: 0.4 });
      if (cell >= 16) page.text(x + c * cell + 2, y + r * cell + 7, cabinetLabel({ column: c, row: r }), { size: Math.min(6, cell / 4), color: MUTED });
    }
  for (const p of s.ports) {
    const color = portColor(p.port);
    const pts = p.cabinets.map((c) => [x + (c.column + 0.5) * cell, y + (c.row + 0.5) * cell] as const);
    page.path(pts, { stroke: color, lineWidth: Math.max(0.8, Math.min(2, cell / 14)) });
    // Arrowhead into the last cabinet, so the direction reads without the legend.
    if (pts.length >= 2) {
      const [ax, ay] = pts[pts.length - 2];
      const [bx, by] = pts[pts.length - 1];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      const h = Math.max(2.5, Math.min(5, cell / 6));
      page.path([[bx, by], [bx - ux * h - uy * h * 0.6, by - uy * h + ux * h * 0.6], [bx - ux * h + uy * h * 0.6, by - uy * h - ux * h * 0.6]], { fill: color, close: true });
    }
    // The input: a dot with the port number where the cable from the processor plugs in.
    const [sx, sy] = pts[0];
    const rad = Math.max(4, Math.min(6.5, cell / 5));
    page.path(circle(sx, sy, rad), { fill: color, close: true });
    page.text(sx, sy + rad * 0.45, String(p.port), { size: rad * 1.25, bold: true, color: [1, 1, 1], align: "center" });
  }
  page.rect(x, y, gw, gh, { stroke: INK, lineWidth: 0.6 });
  return { width: gw, height: gh };
}

function circle(cx: number, cy: number, r: number): [number, number][] {
  return Array.from({ length: 16 }, (_, i) => [cx + r * Math.cos((i / 16) * 2 * Math.PI), cy + r * Math.sin((i / 16) * 2 * Math.PI)]);
}

const span = (cabinets: readonly { column: number; row: number }[]) =>
  cabinets.length ? `${cabinetLabel(cabinets[0])} to ${cabinetLabel(cabinets[cabinets.length - 1])}` : "";

/** The cabling sheet as a PDF: settings and totals, then one section per screen with its snake, ports and circuits. */
export function renderCablingPdf(sheet: CablingSheet): Uint8Array {
  const w = new SheetWriter("Cabling sheet", sheet.projectName, sheet.generatedAt);
  const page = w.page;
  page.text(MARGIN, w.y + 10, "CABLING SHEET", { size: 8, bold: true, color: MUTED });
  page.text(MARGIN, w.y + 32, fitText(sheet.projectName, w.width - 220, { size: 20, bold: true }), { size: 20, bold: true, color: INK });
  page.text(MARGIN + w.width, w.y + 32, `Revision ${sheet.revision}  ·  Generated ${sheet.generatedAt.replace("T", " ").slice(0, 16)} UTC`, { size: 8, color: MUTED, align: "right" });
  w.y += 46;

  w.facts([
    ["Port capacity", `${n(sheet.capacity.pixelsPerPort)} px · ${sheet.capacity.basis}`],
    ["Cable path", `${PATH[sheet.path]}, from ${sheet.start}`],
    ["Circuit", `${sheet.volts} V · ${sheet.circuitAmps} A · ${sheet.loadingPercent} %`],
    ["Ports", `${sheet.totals.ports} for ${n(sheet.totals.cabinets)} cabinets`],
    ["Power max / typical", `${milli(sheet.totals.maxPowerMw, "W")} / ${milli(sheet.totals.typicalPowerMw, "W")}`],
    ["Circuits", sheet.totals.circuits === null ? "unknown" : String(sheet.totals.circuits)],
  ]);
  w.paragraph(`Processor: ${sheet.capacity.label}. Usable power per circuit: ${milli(sheet.circuitCapacityMw, "W")}.`, { color: MUTED });
  for (const f of sheet.findings) w.paragraph(`!  ${f}`, { color: WARN, bold: true });

  for (const s of sheet.screens) {
    w.heading(`${s.screenName} · ${s.cabinetName} · ${s.columns} × ${s.rows}`);
    const diagH = Math.min(220, Math.max(60, s.rows * 30));
    w.ensure(diagH + 20);
    const top = w.y;
    const diagW = w.width * 0.55;
    const drawn = cablingDiagram(w, s, MARGIN, top, diagW, diagH);
    // Facts beside the diagram.
    const fx = MARGIN + Math.max(drawn.width, 120) + 18;
    const facts: [string, string][] = [
      ["One cabinet", `${n(s.cabinetPixels)} px`],
      ["Cabinets per port, at most", s.cabinetsPerPort ? String(s.cabinetsPerPort) : "none fit"],
      ["Ports", String(s.ports.length)],
      ["Max per cabinet", s.maxPowerMw === null ? "unknown" : `${milli(s.maxPowerMw, "W")} · ${milli(s.maxCurrentMa, "A")}`],
      ["Typical per cabinet", s.typicalPowerMw === null ? "unknown" : `${milli(s.typicalPowerMw, "W")} · ${milli(s.typicalCurrentMa, "A")}`],
      ["Screen max / typical", `${milli(s.totalMaxPowerMw, "W")} / ${milli(s.totalTypicalPowerMw, "W")}`],
      ["Cabinets per circuit", s.cabinetsPerCircuit === null ? "unknown" : String(s.cabinetsPerCircuit)],
    ];
    facts.forEach(([label, value], i) => {
      const y = top + 9 + i * 13;
      w.page.text(fx, y, label, { size: 7.5, color: MUTED });
      w.page.text(fx + 120, y, value, { size: 8, bold: true, color: value === "unknown" ? WARN : INK });
    });
    w.page.text(fx, top + 9 + facts.length * 13 + 4, "Numbered dot: where the cable from the port plugs in. Arrow: last cabinet of the chain.", { size: 6.5, color: MUTED });
    w.y = top + Math.max(drawn.height, facts.length * 13 + 20) + 6;
    if (s.problem) w.paragraph(s.problem, { color: WARN });

    if (s.ports.length) {
      w.gap(2);
      w.table(
        [
          { header: "Port", width: 6, align: "right" },
          { header: "Cable (first to last)", width: 16 },
          { header: "Cabinets", width: 8, align: "right" },
          { header: "Block at (col, row)", width: 12, align: "right" },
          { header: "Cols × rows", width: 10, align: "right" },
          { header: "Offset in screen (px)", width: 14, align: "right" },
          { header: "Pixels", width: 11, align: "right" },
          { header: "Load", width: 8, align: "right" },
        ],
        s.ports.map((p) => [
          String(p.port),
          span(p.cabinets),
          String(p.cabinets.length),
          `${p.block.column + 1}, ${p.block.row + 1}`,
          `${p.block.columns} × ${p.block.rows}`,
          `${p.offsetPx.x}, ${p.offsetPx.y}`,
          `${n(p.pixels)} / ${n(p.capacity)}`,
          `${p.loadPercent} %`,
        ]),
        { rowColors: s.ports.map((p) => portColor(p.port)) },
      );
    }
    if (s.circuits?.length) {
      w.gap(6);
      w.table(
        [
          { header: "Circuit", width: 8, align: "right" },
          { header: "Cabinets (first to last)", width: 22 },
          { header: "Count", width: 8, align: "right" },
          { header: "Max power", width: 12, align: "right" },
          { header: `Max current at ${sheet.volts} V`, width: 14, align: "right" },
          { header: "Of breaker", width: 10, align: "right" },
        ],
        s.circuits.map((c) => [String(c.circuit), span(c.cabinets), String(c.cabinets.length), milli(c.maxPowerMw, "W"), milli(c.maxCurrentMa, "A"), `${Math.ceil((c.maxCurrentMa * 100) / (sheet.circuitAmps * 1000))} %`]),
      );
    } else if (s.circuits === null) {
      w.paragraph("Circuits: unknown. The cabinet's maximum power isn't in the catalogue, so no circuit plan is made.", { color: WARN });
    }
  }

  w.heading("Assumptions");
  for (const a of sheet.assumptions) w.paragraph(`•  ${a}`);
  w.gap(4);
  w.paragraph(sheet.disclaimer, { color: MUTED, bold: true });
  return w.finish();
}

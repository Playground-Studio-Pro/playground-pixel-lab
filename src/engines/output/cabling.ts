import { CATALOG_CABINETS, sameCabinetProfile, type CabinetSpecs } from "@/domain/cabinets";
import type { SourceRef } from "@/domain/engineering";
import type { CabinetProfile, Project } from "@/domain/model";
import type { ResolvedMapping } from "@/engines/mapping";

/**
 * Cabling sheet: data chains per processor port and power per circuit, for the technician who builds the wall. Pure.
 *
 * Data: each port carries whole cabinets up to the port's pixel capacity. A screen is cut into blocks of whole
 * columns (or rows) when at least one fits a port, otherwise a column is cut along the cable. Inside a block the
 * cable snakes from the chosen start corner. Cabinet positions are 0-based column and row in the screen, row 0 at
 * the top.
 *
 * Power: only from catalogue values (`CATALOG_CABINETS`, docs/engineering/LED_HARDWARE_CATALOG.md). A cabinet that
 * isn't in the catalogue, or whose value the catalogue leaves empty, gives `null`: shown as "unknown", never guessed.
 * Circuits are planned on maximum power, single phase, one screen per circuit.
 *
 * Units are integers: pixels, milliwatts, milliamps, volts, amps, percent.
 */

/** A port capacity as a source states it. The basis is always shown with the number. */
export interface PortCapacity {
  readonly id: string;
  readonly label: string;
  readonly pixelsPerPort: number;
  /** The conditions the number holds for, for example "8-bit". */
  readonly basis: string;
  /** Ports on one processor or card, when stated. */
  readonly ports: number | null;
  readonly sources: readonly SourceRef[];
}

const MCTRL4K_SOURCE: SourceRef = {
  id: "novastar-mctrl4k-spec",
  title: "MCTRL4K Specifications Rev1.0.1",
  publisher: "NovaStar",
  url: "https://www.rentex.com/wp-content/uploads/2018/02/NovaStar-Controller-MCTRL4K-Specifications-Rev1.0.1.pdf",
  accessed: "2026-11-20",
};
const H_SERIES_SOURCE: SourceRef = {
  id: "novastar-h-series-spec",
  title: "H Series Video Wall Splicer Specifications V1.0.0",
  publisher: "NovaStar",
  url: "https://cdn.shopify.com/s/files/1/0150/7190/3844/files/H_Series_Video_Wall_Splicer_Specifications-V1.0.0.pdf",
  accessed: "2026-11-20",
};

/** Per-port figures from the hardware catalogue: NovaStar's own documents only. Not checked against the PDF yet. */
export const PORT_CAPACITIES: readonly PortCapacity[] = [
  { id: "mctrl4k-8bit", label: "NovaStar MCTRL4K, 8-bit", pixelsPerPort: 650_000, basis: "8-bit", ports: 16, sources: [MCTRL4K_SOURCE] },
  { id: "mctrl4k-10bit", label: "NovaStar MCTRL4K, 10/12-bit", pixelsPerPort: 320_000, basis: "10/12-bit", ports: 16, sources: [MCTRL4K_SOURCE] },
  { id: "h-4k-card-8bit", label: "NovaStar H series 4K sending card, 8-bit", pixelsPerPort: 650_000, basis: "8-bit", ports: 16, sources: [H_SERIES_SOURCE] },
  { id: "h-4k-card-10bit", label: "NovaStar H series 4K sending card, 10-bit", pixelsPerPort: 320_000, basis: "10-bit", ports: 16, sources: [H_SERIES_SOURCE] },
];

export type CablePath = "columns" | "rows";
export type StartCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface CablingOptions {
  readonly capacity: PortCapacity;
  /** "columns": the cable runs up and down a column, then steps to the next. "rows": along a row. */
  readonly path: CablePath;
  readonly start: StartCorner;
  /** Supply voltage, whole volts. */
  readonly volts: number;
  /** Circuit breaker rating, whole amps. */
  readonly circuitAmps: number;
  /** Planned loading of a circuit, whole percent of its rating. An assumption, shown on the sheet. */
  readonly loadingPercent: number;
  readonly generatedAt: string;
  /** Specs of a project cabinet. Defaults to the catalogue; tests inject their own. */
  readonly specs?: (cabinet: CabinetProfile) => Pick<CabinetSpecs, "maxPowerMw" | "typicalPowerMw"> | null;
}

export interface CabinetPosition {
  readonly column: number;
  readonly row: number;
}

export interface PortChain {
  /** 1-based, numbered in screen order across the project. */
  readonly port: number;
  readonly screenName: string;
  /** Cabinets in cable order: the first is where the cable from the processor plugs in. */
  readonly cabinets: readonly CabinetPosition[];
  readonly pixels: number;
  readonly capacity: number;
  /** Whole percent of capacity, rounded up so a near-full port never reads as having room. */
  readonly loadPercent: number;
  /** The block's top-left cabinet and size in cabinets, as NovaLCT asks for them. */
  readonly block: { readonly column: number; readonly row: number; readonly columns: number; readonly rows: number };
  /** The block's top-left in the screen's own pixels: its offset in the processor canvas when the screen sits at 0, 0. */
  readonly offsetPx: { readonly x: number; readonly y: number };
}

export interface PowerCircuit {
  /** 1-based, numbered in screen order across the project. */
  readonly circuit: number;
  readonly screenName: string;
  /** Cabinets in cable order, the same walk as the data. */
  readonly cabinets: readonly CabinetPosition[];
  readonly maxPowerMw: number;
  /** Rounded up to the whole milliamp. */
  readonly maxCurrentMa: number;
}

export interface ScreenCabling {
  readonly screenName: string;
  readonly color: string;
  readonly cabinetName: string;
  readonly columns: number;
  readonly rows: number;
  readonly cabinetPixels: number;
  /** Most cabinets one port carries. 0 when one cabinet is already more than a port. */
  readonly cabinetsPerPort: number;
  readonly ports: readonly PortChain[];
  /** Per cabinet; null when the catalogue doesn't state it. */
  readonly maxPowerMw: number | null;
  readonly typicalPowerMw: number | null;
  /** Per cabinet at `volts`, rounded up to the whole milliamp; null when power is unknown. */
  readonly maxCurrentMa: number | null;
  readonly typicalCurrentMa: number | null;
  /** Screen totals; null when power is unknown. */
  readonly totalMaxPowerMw: number | null;
  readonly totalTypicalPowerMw: number | null;
  readonly cabinetsPerCircuit: number | null;
  readonly circuits: readonly PowerCircuit[] | null;
  readonly problem: string | null;
}

export interface CablingSheet {
  readonly projectName: string;
  readonly revision: number;
  readonly generatedAt: string;
  readonly capacity: PortCapacity;
  readonly path: CablePath;
  readonly start: StartCorner;
  readonly volts: number;
  readonly circuitAmps: number;
  readonly loadingPercent: number;
  /** Usable power of one circuit: volts × amps × loading, in milliwatts. */
  readonly circuitCapacityMw: number;
  readonly screens: readonly ScreenCabling[];
  readonly totals: {
    readonly cabinets: number;
    readonly ports: number;
    /** Null when any screen's power is unknown: a partial total is never shown as a total. */
    readonly maxPowerMw: number | null;
    readonly typicalPowerMw: number | null;
    readonly circuits: number | null;
  };
  readonly findings: readonly string[];
  readonly assumptions: readonly string[];
  readonly disclaimer: string;
}

export const CABLING_DISCLAIMER =
  "Planning estimate from data-sheet values that are not yet checked against the manufacturer's PDF. Cables, processors, rigging and inrush current are not included. Local electrical code and a qualified electrician decide.";

/** The catalogue entry a project cabinet was copied from: same id and same geometry, or nothing. */
export function catalogSpecs(cabinet: CabinetProfile): CabinetSpecs | null {
  return CATALOG_CABINETS.find((c) => c.id === cabinet.id && sameCabinetProfile(c, cabinet)) ?? null;
}

/** A cabinet's label as the test card prints it: row letter, then 1-based column. Top-left is A1. */
export function cabinetLabel(position: CabinetPosition): string {
  let n = position.row + 1;
  let letters = "";
  while (n > 0) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return `${letters}${position.column + 1}`;
}

const ceilDiv = (a: number, b: number) => Math.floor((a + b - 1) / b);

/** The snake through one block, from its start corner. Lines are columns or rows; the cable reverses on each line. */
export function snake(block: { column: number; row: number; columns: number; rows: number }, path: CablePath, start: StartCorner): CabinetPosition[] {
  const fromRight = start.endsWith("right");
  const fromBottom = start.startsWith("bottom");
  const cols = Array.from({ length: block.columns }, (_, i) => block.column + (fromRight ? block.columns - 1 - i : i));
  const rows = Array.from({ length: block.rows }, (_, i) => block.row + (fromBottom ? block.rows - 1 - i : i));
  const out: CabinetPosition[] = [];
  if (path === "columns") cols.forEach((column, i) => (i % 2 ? [...rows].reverse() : rows).forEach((row) => out.push({ column, row })));
  else rows.forEach((row, i) => (i % 2 ? [...cols].reverse() : cols).forEach((column) => out.push({ column, row })));
  return out;
}

interface Chain {
  readonly cabinets: CabinetPosition[];
  readonly block: { column: number; row: number; columns: number; rows: number };
}

/** Cuts a screen into port chains of at most `perPort` cabinets. */
function chains(columns: number, rows: number, perPort: number, path: CablePath, start: StartCorner): Chain[] {
  const lineLength = path === "columns" ? rows : columns;
  const lineCount = path === "columns" ? columns : rows;
  // Lines are taken from the start side, so port 1 starts at the chosen corner.
  const fromEnd = path === "columns" ? start.endsWith("right") : start.startsWith("bottom");
  const lineIndex = (i: number) => (fromEnd ? lineCount - 1 - i : i);
  const result: Chain[] = [];
  const linesPerPort = Math.floor(perPort / lineLength);
  if (linesPerPort >= 1) {
    for (let first = 0; first < lineCount; first += linesPerPort) {
      const count = Math.min(linesPerPort, lineCount - first);
      const a = lineIndex(first);
      const b = lineIndex(first + count - 1);
      const lo = Math.min(a, b);
      const block = path === "columns" ? { column: lo, row: 0, columns: count, rows } : { column: 0, row: lo, columns, rows: count };
      result.push({ block, cabinets: snake(block, path, start) });
    }
    return result;
  }
  // A whole line is more than a port: each line is cut along the cable into pieces of `perPort`.
  for (let i = 0; i < lineCount; i++) {
    const line = lineIndex(i);
    const block = path === "columns" ? { column: line, row: 0, columns: 1, rows } : { column: 0, row: line, columns, rows: 1 };
    const walk = snake(block, path, start);
    for (let k = 0; k < walk.length; k += perPort) {
      const piece = walk.slice(k, k + perPort);
      const cs = piece.map((p) => p.column);
      const rs = piece.map((p) => p.row);
      const column = Math.min(...cs);
      const row = Math.min(...rs);
      result.push({ cabinets: piece, block: { column, row, columns: Math.max(...cs) - column + 1, rows: Math.max(...rs) - row + 1 } });
    }
  }
  return result;
}

function checkOptions(o: CablingOptions) {
  const whole = (name: string, v: number) => {
    if (!Number.isInteger(v) || v <= 0) throw new RangeError(`${name} must be a whole number above 0, got ${v}.`);
  };
  whole("Volts", o.volts);
  whole("Circuit amps", o.circuitAmps);
  whole("Loading percent", o.loadingPercent);
  whole("Pixels per port", o.capacity.pixelsPerPort);
  if (o.loadingPercent > 100) throw new RangeError(`Loading percent can't pass 100, got ${o.loadingPercent}.`);
}

export function buildCablingSheet(project: Project, mapping: ResolvedMapping, options: CablingOptions): CablingSheet {
  checkOptions(options);
  const { capacity, path, start, volts, circuitAmps, loadingPercent } = options;
  const specsOf = options.specs ?? catalogSpecs;
  // V × A × % ÷ 100 × 1000 = mW, in integers: 230 V × 16 A × 80 % = 2 944 000 mW.
  const circuitCapacityMw = (volts * circuitAmps * 1000 * loadingPercent) / 100;
  const findings: string[] = [];
  let nextPort = 1;
  let nextCircuit = 1;

  const screens: ScreenCabling[] = mapping.screens.map((s) => {
    const cabinetPixels = s.cabinet.pixelsX * s.cabinet.pixelsY;
    const perPort = Math.floor(capacity.pixelsPerPort / cabinetPixels);
    const specs = specsOf(s.cabinet);
    const maxPowerMw = specs?.maxPowerMw ?? null;
    const typicalPowerMw = specs?.typicalPowerMw ?? null;
    const count = s.columns * s.rows;
    let problem: string | null = null;

    let ports: PortChain[] = [];
    let walk: CabinetPosition[] = [];
    if (perPort === 0) {
      problem = `One cabinet is ${cabinetPixels.toLocaleString("en-US")} px, more than one port carries (${capacity.pixelsPerPort.toLocaleString("en-US")} px at ${capacity.basis}).`;
      findings.push(`${s.name}: ${problem}`);
    } else {
      ports = chains(s.columns, s.rows, perPort, path, start).map((c) => {
        const pixels = c.cabinets.length * cabinetPixels;
        return {
          port: nextPort++,
          screenName: s.name,
          cabinets: c.cabinets,
          pixels,
          capacity: capacity.pixelsPerPort,
          loadPercent: ceilDiv(pixels * 100, capacity.pixelsPerPort),
          block: c.block,
          offsetPx: { x: c.block.column * s.cabinet.pixelsX, y: c.block.row * s.cabinet.pixelsY },
        };
      });
      walk = ports.flatMap((p) => p.cabinets);
    }

    let cabinetsPerCircuit: number | null = null;
    let circuits: PowerCircuit[] | null = null;
    if (maxPowerMw !== null && maxPowerMw > 0) {
      cabinetsPerCircuit = Math.floor(circuitCapacityMw / maxPowerMw);
      if (cabinetsPerCircuit === 0) {
        findings.push(`${s.name}: one cabinet (${maxPowerMw / 1000} W max) is more than one circuit carries at ${volts} V / ${circuitAmps} A, ${loadingPercent} %.`);
      } else {
        // Power follows the data walk, so a circuit feeds neighbouring cabinets. Without a walk it goes column by column.
        const order = walk.length ? walk : snake({ column: 0, row: 0, columns: s.columns, rows: s.rows }, path, start);
        circuits = [];
        for (let k = 0; k < order.length; k += cabinetsPerCircuit) {
          const cabinets = order.slice(k, k + cabinetsPerCircuit);
          const mw = cabinets.length * maxPowerMw;
          circuits.push({ circuit: nextCircuit++, screenName: s.name, cabinets, maxPowerMw: mw, maxCurrentMa: ceilDiv(mw, volts) });
        }
      }
    }

    return {
      screenName: s.name,
      color: s.color,
      cabinetName: s.cabinet.name,
      columns: s.columns,
      rows: s.rows,
      cabinetPixels,
      cabinetsPerPort: perPort,
      ports,
      maxPowerMw,
      typicalPowerMw,
      // mW ÷ V = mA.
      maxCurrentMa: maxPowerMw === null ? null : ceilDiv(maxPowerMw, volts),
      typicalCurrentMa: typicalPowerMw === null ? null : ceilDiv(typicalPowerMw, volts),
      totalMaxPowerMw: maxPowerMw === null ? null : maxPowerMw * count,
      totalTypicalPowerMw: typicalPowerMw === null ? null : typicalPowerMw * count,
      cabinetsPerCircuit,
      circuits,
      problem,
    };
  });

  const unknownPower = screens.filter((s) => s.maxPowerMw === null).map((s) => `${s.screenName} (${s.cabinetName})`);
  if (unknownPower.length) findings.push(`Power unknown for ${unknownPower.join(", ")}: the cabinet isn't in the catalogue or its value isn't stated.`);
  const totalPorts = screens.reduce((n, s) => n + s.ports.length, 0);
  if (capacity.ports !== null && totalPorts > capacity.ports) findings.push(`${totalPorts} ports needed; one ${capacity.label.split(",")[0]} has ${capacity.ports}.`);
  for (const u of mapping.unresolved) findings.push(`${u.name} is left out: it has no size in this project.`);

  const all = <K extends "totalMaxPowerMw" | "totalTypicalPowerMw">(k: K) =>
    screens.length && screens.every((s) => s[k] !== null) ? screens.reduce((n, s) => n + (s[k] ?? 0), 0) : null;

  return {
    projectName: project.meta.name,
    revision: project.meta.revision,
    generatedAt: options.generatedAt,
    capacity,
    path,
    start,
    volts,
    circuitAmps,
    loadingPercent,
    circuitCapacityMw,
    screens,
    totals: {
      cabinets: screens.reduce((n, s) => n + s.columns * s.rows, 0),
      ports: totalPorts,
      maxPowerMw: all("totalMaxPowerMw"),
      typicalPowerMw: all("totalTypicalPowerMw"),
      circuits: screens.length && screens.every((s) => s.circuits) ? screens.reduce((n, s) => n + (s.circuits?.length ?? 0), 0) : null,
    },
    findings,
    assumptions: [
      `Port capacity ${capacity.pixelsPerPort.toLocaleString("en-US")} px at ${capacity.basis}, from ${capacity.sources.map((r) => `${r.publisher} ${r.title}`).join("; ")}. Capacity falls at higher bit depth, frame rate and with HDR.`,
      `Circuits are planned on maximum power at ${loadingPercent} % of the breaker rating: a common practice, not a rule from these sources.`,
      "Single phase, one screen per circuit, power cabled in the same order as data.",
      "Port and circuit numbers are suggestions in screen order. Redundancy (a second cable from the far end) is not shown.",
    ],
    disclaimer: CABLING_DISCLAIMER,
  };
}

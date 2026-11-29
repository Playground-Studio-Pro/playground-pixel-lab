import { describe, expect, it } from "vitest";
import { CATALOG_CABINETS, catalogProfile } from "@/domain/cabinets";
import * as ops from "@/engines/project-ops";
import { resolveMapping } from "@/engines/mapping";
import { buildCablingSheet, PORT_CAPACITIES, snake, type CablingOptions } from "@/engines/output/cabling";
import { buildContentSpec, distinctScreenSlugs, mp4Filename } from "@/engines/output/content-spec";
import { distinctSlugs, planScreenBatch } from "@/modules/output/batch-export";
import { CAB, testContext, threeScreenProject } from "./helpers";

const AT = "2026-11-28T10:00:00.000Z";
const BP2V2 = CATALOG_CABINETS.find((c) => c.id === "catalog-roe-bp2v2")!;
const MCTRL4K_8 = PORT_CAPACITIES.find((c) => c.id === "mctrl4k-8bit")!;

function bp2v2Wall(columns = 12, rows = 6) {
  const ctx = testContext();
  let project = ops.addCabinet(ops.createProject({ name: "Worked example" }, ctx), catalogProfile(BP2V2));
  project = ops.addScreen(project, { name: "Main", cabinetId: BP2V2.id, columns, rows }, ctx);
  return project;
}

const options = (over: Partial<CablingOptions> = {}): CablingOptions => ({
  capacity: MCTRL4K_8,
  path: "columns",
  start: "top-left",
  volts: 230,
  circuitAmps: 16,
  loadingPercent: 80,
  generatedAt: AT,
  ...over,
});

describe("content spec sheet", () => {
  it("lists every screen with cabinets, pixels and millimetres from the mapping", () => {
    const { project } = threeScreenProject();
    const mapping = resolveMapping(project);
    const sheet = buildContentSpec(project, mapping, { fps: 30, generatedAt: AT });
    expect(sheet.screens.map((s) => [s.name, s.columns, s.rows, s.cabinetCount, s.widthPx, s.heightPx, s.widthMm, s.heightMm])).toEqual([
      ["Left", 4, 6, 24, 512, 768, "2000", "3000"],
      ["Center", 12, 6, 72, 1536, 768, "6000", "3000"],
      ["Right", 3, 5, 15, 384, 640, "1500", "2500"],
    ]);
    expect(sheet.master).toEqual({ width: mapping.master.width, height: mapping.master.height });
    expect(sheet.screens.map((s) => s.masterX)).toEqual(mapping.screens.map((s) => s.masterRect.x));
    expect(sheet.screens.every((s) => s.cabinetName === CAB.name)).toBe(true);
    expect(sheet.generatedAt).toBe(AT);
  });

  it("gives each output its slices in output space and where they read from in master space", () => {
    const { project } = threeScreenProject();
    const mapping = resolveMapping(project);
    const sheet = buildContentSpec(project, mapping, { fps: 25, generatedAt: AT });
    expect(sheet.outputs).toHaveLength(mapping.outputs.length);
    const slices = sheet.outputs.flatMap((o) => o.slices);
    expect(slices).toHaveLength(3);
    for (const s of mapping.screens) {
      const slice = slices.find((x) => x.label === s.name)!;
      expect(slice).toMatchObject({ x: s.outputRect.x, y: s.outputRect.y, width: s.outputRect.width, height: s.outputRect.height, masterX: s.masterRect.x, masterY: s.masterRect.y });
    }
    expect(sheet.outputs[0].label).toMatch(/^OUT 1 · /);
  });

  it("names files the way the MP4 export does, with placeholders for content and seconds", () => {
    const { project } = threeScreenProject();
    const mapping = resolveMapping(project);
    const sheet = buildContentSpec(project, mapping, { fps: 50, generatedAt: AT });
    expect(sheet.fps).toBe(50);
    expect(sheet.codec).toMatch(/H\.264/);
    expect(sheet.filePattern).toBe("<project>-<content>-<target>-<W>x<H>-50fps-<seconds>s.mp4");
    const left = sheet.files.find((f) => f.target === "Left")!;
    expect(left.filename).toBe("test-show-CONTENT-left-512x768-50fps-Ns.mp4");
    // The batch export gives the same name once CONTENT and N are filled in.
    const batch = planScreenBatch(mapping, { projectName: project.meta.name, sourceLabel: "CONTENT", fps: 50, seconds: 10 });
    expect(batch.files.find((f) => f.target.label === "Left")!.filename).toBe(left.filename.replace("-Ns.mp4", "-10s.mp4"));
    expect(sheet.files[0]).toMatchObject({ kind: "master", target: "Master canvas" });
  });

  it("keeps a size H.264 can't take, with the reason, never resized", () => {
    const project = bp2v2Wall(24, 2); // 4224 px wide
    const sheet = buildContentSpec(project, resolveMapping(project), { fps: 30, generatedAt: AT });
    const screen = sheet.files.find((f) => f.kind === "screen")!;
    expect(screen.width).toBe(4224);
    expect(screen.problem).toMatch(/4096/);
  });

  it("rejects a fractional frame rate", () => {
    const { project } = threeScreenProject();
    expect(() => buildContentSpec(project, resolveMapping(project), { fps: 29.97, generatedAt: AT })).toThrow(RangeError);
  });

  it("shares the batch export's slug rule", () => {
    expect(distinctSlugs).toBe(distinctScreenSlugs);
    expect(distinctScreenSlugs(["A", "a", "A-2"])).toEqual(["a", "a-3", "a-2"]);
    expect(mp4Filename({ project: "p", content: "c", target: "t", width: 2, height: 4, fps: 30, seconds: 5 })).toBe("p-c-t-2x4-30fps-5s.mp4");
  });
});

describe("snake", () => {
  it("runs down the first column, up the next, from the top-left", () => {
    expect(snake({ column: 0, row: 0, columns: 2, rows: 3 }, "columns", "top-left")).toEqual([
      { column: 0, row: 0 }, { column: 0, row: 1 }, { column: 0, row: 2 },
      { column: 1, row: 2 }, { column: 1, row: 1 }, { column: 1, row: 0 },
    ]);
  });

  it("runs along rows from the bottom-right", () => {
    expect(snake({ column: 0, row: 0, columns: 3, rows: 2 }, "rows", "bottom-right")).toEqual([
      { column: 2, row: 1 }, { column: 1, row: 1 }, { column: 0, row: 1 },
      { column: 0, row: 0 }, { column: 1, row: 0 }, { column: 2, row: 0 },
    ]);
  });
});

describe("cabling sheet", () => {
  it("matches the catalogue's worked example: 12 × 6 BP2V2 on an MCTRL4K at 8-bit", () => {
    const project = bp2v2Wall();
    const sheet = buildCablingSheet(project, resolveMapping(project), options());
    const [main] = sheet.screens;
    expect(main.cabinetPixels).toBe(30_976);
    expect(main.cabinetsPerPort).toBe(20);
    // Three whole columns per port: 18 cabinets, 557 568 px, 86 % of capacity, 4 ports.
    expect(main.ports.map((p) => [p.port, p.cabinets.length, p.pixels, p.loadPercent])).toEqual([
      [1, 18, 557_568, 86],
      [2, 18, 557_568, 86],
      [3, 18, 557_568, 86],
      [4, 18, 557_568, 86],
    ]);
    expect(main.ports[1].block).toEqual({ column: 3, row: 0, columns: 3, rows: 6 });
    expect(main.ports[1].offsetPx).toEqual({ x: 528, y: 0 });
    expect(main.ports[1].cabinets[0]).toEqual({ column: 3, row: 0 });
    // Power: 72 × 190 W = 13 680 W max, 72 × 95 W = 6 840 W average.
    expect(sheet.totals.maxPowerMw).toBe(13_680_000);
    expect(sheet.totals.typicalPowerMw).toBe(6_840_000);
    // 230 V / 16 A at 80 %: 15 cabinets a circuit, 5 circuits.
    expect(sheet.circuitCapacityMw).toBe(2_944_000);
    expect(main.cabinetsPerCircuit).toBe(15);
    expect(main.circuits?.map((c) => c.cabinets.length)).toEqual([15, 15, 15, 15, 12]);
    expect(main.circuits?.[0].maxCurrentMa).toBe(Math.ceil((15 * 190_000) / 230));
    expect(main.maxCurrentMa).toBe(827); // 190 W ÷ 230 V = 0.8261 A, rounded up
    expect(sheet.totals).toMatchObject({ cabinets: 72, ports: 4, circuits: 5 });
    expect(sheet.findings).toEqual([]);
  });

  it("at 120 V / 20 A fits 10 cabinets a circuit and needs 8 circuits", () => {
    const project = bp2v2Wall();
    const sheet = buildCablingSheet(project, resolveMapping(project), options({ volts: 120, circuitAmps: 20 }));
    expect(sheet.screens[0].cabinetsPerCircuit).toBe(10);
    expect(sheet.totals.circuits).toBe(8);
  });

  it("covers every cabinet exactly once, from the start corner", () => {
    const project = bp2v2Wall(7, 5);
    for (const path of ["columns", "rows"] as const)
      for (const start of ["top-left", "top-right", "bottom-left", "bottom-right"] as const) {
        const sheet = buildCablingSheet(project, resolveMapping(project), options({ path, start, capacity: { ...MCTRL4K_8, pixelsPerPort: 30_976 * 7 } }));
        const all = sheet.screens[0].ports.flatMap((p) => p.cabinets).map((c) => `${c.column},${c.row}`);
        expect(new Set(all).size).toBe(35);
        expect(all).toHaveLength(35);
        const first = sheet.screens[0].ports[0].cabinets[0];
        expect(first.column).toBe(start.endsWith("right") ? 6 : 0);
        expect(first.row).toBe(start.startsWith("bottom") ? 4 : 0);
        for (const p of sheet.screens[0].ports) expect(p.pixels).toBeLessThanOrEqual(p.capacity);
      }
  });

  it("cuts a column along the cable when one column is more than a port", () => {
    const project = bp2v2Wall(2, 6);
    const capacity = { ...MCTRL4K_8, pixelsPerPort: 30_976 * 4 }; // 4 cabinets a port, 6 in a column
    const sheet = buildCablingSheet(project, resolveMapping(project), options({ capacity }));
    expect(sheet.screens[0].ports.map((p) => p.cabinets.length)).toEqual([4, 2, 4, 2]);
    expect(sheet.screens[0].ports[1].block).toEqual({ column: 0, row: 4, columns: 1, rows: 2 });
  });

  it("says when one cabinet is more than a port", () => {
    const project = bp2v2Wall(2, 2);
    const sheet = buildCablingSheet(project, resolveMapping(project), options({ capacity: { ...MCTRL4K_8, pixelsPerPort: 30_000 } }));
    expect(sheet.screens[0].cabinetsPerPort).toBe(0);
    expect(sheet.screens[0].ports).toEqual([]);
    expect(sheet.screens[0].problem).toMatch(/more than one port/);
  });

  it("shows unknown power for a cabinet outside the catalogue, and no partial total", () => {
    const { project } = threeScreenProject();
    const sheet = buildCablingSheet(project, resolveMapping(project), options());
    expect(sheet.screens.every((s) => s.maxPowerMw === null && s.circuits === null && s.maxCurrentMa === null)).toBe(true);
    expect(sheet.totals.maxPowerMw).toBeNull();
    expect(sheet.totals.circuits).toBeNull();
    expect(sheet.findings.some((f) => f.startsWith("Power unknown"))).toBe(true);
  });

  it("doesn't take catalogue power for an edited copy with the same id", () => {
    const project = bp2v2Wall(2, 2);
    const edited = { ...project, cabinets: project.cabinets.map((c) => ({ ...c, pixelsX: 160 as typeof c.pixelsX })) };
    const sheet = buildCablingSheet(edited, resolveMapping(edited), options());
    expect(sheet.screens[0].maxPowerMw).toBeNull();
  });

  it("keeps a missing typical value unknown while max is known", () => {
    const project = bp2v2Wall(2, 2);
    const sheet = buildCablingSheet(project, resolveMapping(project), options({ specs: () => ({ maxPowerMw: 100_000, typicalPowerMw: null }) }));
    expect(sheet.screens[0].totalMaxPowerMw).toBe(400_000);
    expect(sheet.screens[0].typicalCurrentMa).toBeNull();
    expect(sheet.totals.typicalPowerMw).toBeNull();
  });

  it("warns when the plan needs more ports than one processor has", () => {
    const project = bp2v2Wall(18, 6);
    const sheet = buildCablingSheet(project, resolveMapping(project), options({ capacity: PORT_CAPACITIES.find((c) => c.id === "mctrl4k-10bit")! }));
    // 320 000 ÷ 30 976 = 10 cabinets, one column of 6 a port: 18 ports.
    expect(sheet.totals.ports).toBe(18);
    expect(sheet.findings.some((f) => f.includes("18 ports needed"))).toBe(true);
  });

  it("rejects options that aren't whole numbers", () => {
    const project = bp2v2Wall(2, 2);
    expect(() => buildCablingSheet(project, resolveMapping(project), options({ volts: 229.5 }))).toThrow(RangeError);
    expect(() => buildCablingSheet(project, resolveMapping(project), options({ loadingPercent: 120 }))).toThrow(RangeError);
  });
});

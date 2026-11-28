import { describe, expect, it } from "vitest";
import { BUILTIN_CABINETS } from "@/domain/cabinets";
import { buildGuidedProject, layoutFromProposal, parseGuidedRecord, GUIDED_MODULE_VERSION, typed, type DrawingProposal } from "@/engines/guided-led";
import { createProject } from "@/engines/project-ops";
import { addScreen, clampCount, laidOut, nameProblems, planPocket, pocketRecord, screenName, screensFromProposal, screensFromRecord, type PocketScreen } from "@/components/pocket/pocket-plan";
import { glowColors, metres, parseHex, parseThemePref, resolveTheme, rotateHue, stepOpen } from "@/components/pocket/pocket-ui";

const cabinet = BUILTIN_CABINETS[0];
const HD = { width: 1920, height: 1080 };
const ctx = (p: string) => {
  let n = 0;
  return { newId: () => `${p}-${++n}`, now: () => "2026-01-01T00:00:00.000Z" };
};

describe("pocket screens", () => {
  it("names screens A, B … Z, AA", () => {
    expect([0, 1, 25, 26, 27].map(screenName)).toEqual(["Screen A", "Screen B", "Screen Z", "Screen AA", "Screen AB"]);
  });

  it("adds screens with unique keys and names", () => {
    let s = addScreen([]);
    s = addScreen(s);
    s = s.filter((x) => x.key !== "p1");
    s = addScreen(s);
    expect(new Set(s.map((x) => x.key)).size).toBe(2);
    expect(new Set(s.map((x) => x.name)).size).toBe(2);
  });

  it("clamps cabinet counts to whole numbers from 1", () => {
    expect([0, -3, 2.6, Number.NaN, 10_000].map(clampCount)).toEqual([1, 1, 3, 1, 200]);
  });

  it("lays out exactly whole cabinets", () => {
    const [s] = laidOut([{ key: "a", name: "A", columns: 4, rows: 2, gapBeforeUm: 999, yUm: 0 }], cabinet);
    expect(s.widthUm).toBe(4 * cabinet.widthUm);
    expect(s.heightUm).toBe(2 * cabinet.heightUm);
    expect(s.gapBeforeUm).toBe(0);
  });

  it("flags missing and repeated names", () => {
    expect(nameProblems([{ key: "a", name: " ", columns: 1, rows: 1, gapBeforeUm: 0, yUm: 0 }, { key: "b", name: "X", columns: 1, rows: 1, gapBeforeUm: 0, yUm: 0 }, { key: "c", name: "x", columns: 1, rows: 1, gapBeforeUm: 0, yUm: 0 }])).toHaveLength(2);
  });
});

describe("planPocket", () => {
  const screens: PocketScreen[] = [
    { key: "a", name: "Left", columns: 4, rows: 3, gapBeforeUm: 0, yUm: 0 },
    { key: "b", name: "Right", columns: 4, rows: 3, gapBeforeUm: 2_000_000, yUm: 0 },
  ];

  it("sizes from cabinet pixels × count and counts outputs", () => {
    const plan = planPocket(screens, cabinet, HD);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.sized[0].widthPx).toBe(4 * cabinet.pixelsX);
    expect(plan.sized[0].heightPx).toBe(3 * cabinet.pixelsY);
    expect(plan.outputs).toBeGreaterThanOrEqual(1);
  });

  it("asks for what's missing", () => {
    const plan = planPocket([], null, null);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.problems).toHaveLength(3);
  });

  it("refuses a screen larger than one output instead of scaling it", () => {
    const plan = planPocket([{ key: "a", name: "Huge", columns: 200, rows: 1, gapBeforeUm: 0, yUm: 0 }], cabinet, HD);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.problems[0]).toMatch(/Nothing is scaled/);
  });

  it("builds a ready guided project from the plan", () => {
    const plan = planPocket(screens, cabinet, HD);
    if (!plan.ok) throw new Error("plan");
    const base = createProject({ name: "T" }, ctx("p"));
    const built = buildGuidedProject(base, plan.sized, { ...HD, count: plan.outputs }, ctx("s"));
    expect(built.ready).toBe(true);
    expect(built.mapping.screens).toHaveLength(2);
  });
});

describe("pocket record", () => {
  it("round-trips through the guided record schema and the guided layout", () => {
    const screens: PocketScreen[] = [
      { key: "a", name: "Left", columns: 5, rows: 3, gapBeforeUm: 0, yUm: 0 },
      { key: "b", name: "Right", columns: 2, rows: 6, gapBeforeUm: 1_500_000, yUm: 250_000 },
    ];
    const record = pocketRecord(screens, cabinet, { choiceId: "generic-1080", count: 1 }, null);
    const parsed = parseGuidedRecord(JSON.parse(JSON.stringify(record)), GUIDED_MODULE_VERSION);
    expect(parsed).not.toBeNull();
    expect(layoutFromProposal(parsed!.screens, parsed!.gaps).ok).toBe(true);
    const back = screensFromRecord(parsed!, cabinet)!;
    expect(back.map((s) => [s.name, s.columns, s.rows, s.gapBeforeUm, s.yUm])).toEqual([
      ["Left", 5, 3, 0, 0],
      ["Right", 2, 6, 1_500_000, 250_000],
    ]);
  });

  it("reads a drawing proposal as the nearest whole cabinets", () => {
    const proposal: Pick<DrawingProposal, "screens" | "gaps"> = {
      screens: [
        { key: "s1", rect: { x: 0, y: 0, width: 10, height: 5 }, name: typed("Main"), width: typed(cabinet.widthUm * 6 + 10), height: typed(cabinet.heightUm * 3), top: typed(0) },
        { key: "s2", rect: { x: 20, y: 0, width: 4, height: 5 }, name: { value: null, source: "missing" }, width: { value: null, source: "missing" }, height: typed(cabinet.heightUm * 2), top: typed(0) },
      ],
      gaps: [],
    };
    const s = screensFromProposal(proposal, cabinet);
    expect(s.map((x) => [x.name, x.columns, x.rows])).toEqual([
      ["Main", 6, 3],
      ["Screen B", 1, 2],
    ]);
  });
});

describe("pocket ui", () => {
  it("resolves themes, defaulting to dark", () => {
    expect(parseThemePref("nope")).toBe("dark");
    expect(parseThemePref("light")).toBe("light");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("opens steps in order", () => {
    expect(stepOpen("setup", { planOk: false, built: false })).toBe(true);
    expect(stepOpen("review", { planOk: false, built: false })).toBe(false);
    expect(stepOpen("cards", { planOk: true, built: false })).toBe(false);
    expect(stepOpen("cards", { planOk: true, built: true })).toBe(true);
  });

  it("tints the glow from an accent colour", () => {
    expect(parseHex("#0f0")).toEqual({ r: 0, g: 255, b: 0 });
    expect(rotateHue("#FF0000", 120)).toBe("#00FF00");
    expect(rotateHue("#FF0000", -120)).toBe("#0000FF");
    expect(glowColors("not a colour")[0]).toBe("#3EC1E3");
    expect(glowColors("#ff6a1a")[0]).toBe("#FF6A1A");
  });

  it("formats metres", () => {
    expect([3_000_000, 1_500_000, 12_000_000, 500_000].map(metres)).toEqual(["3 m", "1.5 m", "12 m", "0.5 m"]);
  });
});

describe("stage sketch", () => {
  it("places screens left to right with their gaps", async () => {
    const { stageBoxes } = await import("@/components/pocket/pocket-plan");
    const b = stageBoxes(
      [
        { key: "a", name: "A", columns: 2, rows: 1, gapBeforeUm: 0, yUm: 0 },
        { key: "b", name: "B", columns: 1, rows: 1, gapBeforeUm: 300_000, yUm: 100_000 },
      ],
      cabinet,
    );
    expect(b.map((x) => [x.x, x.y, x.w])).toEqual([
      [0, 0, 2 * cabinet.widthUm],
      [2 * cabinet.widthUm + 300_000, 100_000, cabinet.widthUm],
    ]);
  });
});

describe("drawing completeness", () => {
  it("says when a gap is missing", async () => {
    const { drawingComplete } = await import("@/components/pocket/pocket-plan");
    const screen = (key: string, x: number) => ({ key, rect: { x, y: 0, width: 5, height: 5 }, name: typed(key), width: typed(1_000_000), height: typed(1_000_000), top: typed(0) });
    expect(drawingComplete({ screens: [screen("a", 0), screen("b", 10)], gaps: [] })).toBe(false);
    expect(drawingComplete({ screens: [screen("a", 0), screen("b", 10)], gaps: [{ left: "a", right: "b", um: typed(500_000) }] })).toBe(true);
  });
});

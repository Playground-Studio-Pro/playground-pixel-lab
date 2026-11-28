import { describe, expect, it } from "vitest";
import {
  applyBrand,
  BRAND_DATA_VERSION,
  BRAND_MODULE_ID,
  brandPlate,
  CARD_LOGO,
  DEFAULT_BRAND,
  FINALE_LOGO,
  FINALE_TICKS,
  finaleOps,
  fitLogo,
  isBranded,
  MAX_BRAND_NAME,
  MAX_LOGO_CHARS,
  MAX_LOGO_SIDE,
  normalizeHex,
  parseBrandKit,
  storedLogoSize,
  type BrandKit,
} from "@/engines/content/brand";
import { placedColor, wallBuildOps, type WallBuildOp } from "@/engines/content/wall-build/frame";
import { EXIT_TICKS, planWallBuild } from "@/engines/content/wall-build/plan";
import { DEFAULT_WALL_BUILD } from "@/engines/content/wall-build/settings";
import { resolveMapping, type ResolvedMapping } from "@/engines/mapping";
import * as ops from "@/engines/project-ops";
import { readModuleData } from "@/modules/module-data";
import { calibrationFrameFor } from "@/modules/output/calibration-source";
import { createOutputSource, OutputSourceError, parseOutputSettings } from "@/modules/output/output-sources";
import { parseProjectFile, serializeProject } from "@/persistence/schema";
import type { FrameInput } from "@/preview/contract";
import { festivalMainStage, threeScreenProject } from "./helpers";

/** A 1 × 1 transparent PNG. Its bytes don't matter to the engine, only its declared size. */
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const LOGO = { src: PNG, width: 400, height: 100 };
const KIT: BrandKit = { name: "Acme Live", primary: "#C8102E", accent: "#FFD100", logo: LOGO };

describe("brand kit parser", () => {
  it("reads a saved kit as it was written", () => {
    expect(parseBrandKit(KIT, BRAND_DATA_VERSION)).toEqual(KIT);
    expect(parseBrandKit({ ...KIT, logo: null }, 1)).toEqual({ ...KIT, logo: null });
  });

  it("refuses versions it doesn't know and non-objects, so a newer file isn't overwritten with defaults", () => {
    expect(parseBrandKit(KIT, 2)).toBeNull();
    expect(parseBrandKit(KIT, 0)).toBeNull();
    for (const bad of [null, "kit", 3, [KIT]]) expect(parseBrandKit(bad, 1)).toBeNull();
  });

  it("falls back field by field, and normalizes colours and the name", () => {
    expect(parseBrandKit({}, 1)).toEqual(DEFAULT_BRAND);
    expect(parseBrandKit({ name: "  Acme \n  Live ", primary: "c8102e", accent: "#fd1" }, 1)).toEqual({ ...DEFAULT_BRAND, name: "Acme Live", primary: "#C8102E", accent: "#FFDD11" });
    expect(parseBrandKit({ primary: "red", accent: "#12345G", name: 7 }, 1)).toEqual(DEFAULT_BRAND);
    expect(parseBrandKit({ name: "x".repeat(200) }, 1)!.name).toHaveLength(MAX_BRAND_NAME);
  });

  it("drops a logo that fails any check, whole", () => {
    const bad = [
      { ...LOGO, src: "data:image/jpeg;base64,AAAA" },
      { ...LOGO, src: "https://example.com/logo.png" },
      { ...LOGO, src: `${PNG}<script>` },
      { ...LOGO, src: `data:image/png;base64,${"A".repeat(MAX_LOGO_CHARS)}` },
      { ...LOGO, width: 0 },
      { ...LOGO, height: MAX_LOGO_SIDE + 1 },
      { ...LOGO, width: 10.5 },
      { src: PNG },
      "logo",
    ];
    for (const logo of bad) expect(parseBrandKit({ ...KIT, logo }, 1)!.logo).toBeNull();
  });

  it("applies valid changes only; null removes the logo", () => {
    expect(applyBrand(KIT, { primary: "nope", accent: "#00ff00" })).toEqual({ ...KIT, accent: "#00FF00" });
    expect(applyBrand(KIT, { logo: { ...LOGO, width: -1 } }).logo).toEqual(LOGO);
    expect(applyBrand(KIT, { logo: null }).logo).toBeNull();
    expect(isBranded(applyBrand(KIT, { logo: null }))).toBe(false);
    expect(isBranded(KIT)).toBe(true);
    expect(normalizeHex("#abc")).toBe("#AABBCC");
  });

  it("stores a picked image at most 1024 px on its longer side, never scaled up", () => {
    expect(storedLogoSize(4000, 1000)).toEqual({ width: 1024, height: 256 });
    expect(storedLogoSize(300, 3000)).toEqual({ width: 102, height: 1024 });
    expect(storedLogoSize(200, 80)).toEqual({ width: 200, height: 80 });
    expect(storedLogoSize(0, 80)).toBeNull();
    expect(storedLogoSize(Number.NaN, 80)).toBeNull();
  });

  it("travels in the project as modules.brand v1, with no schema change", () => {
    const { project } = threeScreenProject();
    const saved = ops.setModuleData(project, BRAND_MODULE_ID, BRAND_DATA_VERSION, KIT);
    const reopened = parseProjectFile(serializeProject(saved));
    expect(reopened.schemaVersion).toBe(project.schemaVersion);
    expect(readModuleData(reopened, BRAND_MODULE_ID, parseBrandKit)).toEqual(KIT);
  });
});

describe("logo layout", () => {
  it("keeps the aspect ratio, whole pixels, centred", () => {
    const box = fitLogo({ x: 100, y: 50, width: 1920, height: 1080 }, 4, CARD_LOGO)!;
    expect(box).toEqual({ x: 100 + (1920 - 776) / 2, y: 50 + (1080 - 194) / 2, width: 776, height: 194 });
    for (const v of Object.values(box)) expect(Number.isInteger(v)).toBe(true);
  });

  it("stays readable on a small screen and fits inside it", () => {
    // 18 % of 96 px would be 17 px: lifted to the 24 px minimum.
    const small = fitLogo({ x: 0, y: 0, width: 256, height: 96 }, 2, CARD_LOGO)!;
    expect(small.height).toBe(24);
    // A ribbon: the width limit wins and the aspect is kept.
    const ribbon = fitLogo({ x: 0, y: 0, width: 100, height: 400 }, 4, CARD_LOGO)!;
    expect(ribbon.width).toBeLessThanOrEqual(50);
    expect(Math.abs(ribbon.width / ribbon.height - 4)).toBeLessThan(0.3);
    expect(fitLogo({ x: 0, y: 0, width: 10, height: 4 }, 4, CARD_LOGO)).toBeNull();
    expect(fitLogo({ x: 0, y: 0, width: 100, height: 100 }, 0, CARD_LOGO)).toBeNull();
  });

  it("puts the plate and accent strip around the logo, inside the bounds", () => {
    const area = { x: 0, y: 0, width: 640, height: 360 };
    const logo = fitLogo(area, 3, FINALE_LOGO)!;
    const { plate, band } = brandPlate(logo, area);
    expect(plate.x).toBeLessThan(logo.x);
    expect(plate.y + plate.height).toBeGreaterThan(logo.y + logo.height);
    expect(band.y + band.height).toBe(plate.y + plate.height);
    expect(band.y).toBeGreaterThanOrEqual(logo.y + logo.height);
    expect(plate.x >= 0 && plate.y >= 0 && plate.x + plate.width <= 640 && plate.y + plate.height <= 360).toBe(true);
  });
});

function masterInput(mapping: ResolvedMapping): FrameInput {
  return {
    width: mapping.master.width,
    height: mapping.master.height,
    screens: mapping.screens.map((s) => ({ id: s.screenId, name: s.name, x: s.masterRect.x, y: s.masterRect.y, width: s.masterRect.width, height: s.masterRect.height })),
    frame: 0,
    fps: 30,
    context: { project: undefined as never, mapping },
  };
}

describe("branded test card", () => {
  const mapping = resolveMapping(festivalMainStage());
  const input = masterInput(mapping);
  const largest = [...mapping.screens].sort((a, b) => b.masterRect.width * b.masterRect.height - a.masterRect.width * a.masterRect.height)[0].masterRect;

  it("without a logo, the kit changes nothing: the Playground card, node for node", () => {
    for (const mode of ["identification", "calibration"] as const) {
      for (const logo of ["center", "watermark", "off"] as const) {
        const plain = calibrationFrameFor(input, { mode, logo });
        expect(calibrationFrameFor(input, { mode, logo, brand: { ...KIT, logo: null } }).nodes).toEqual(plain.nodes);
        expect(calibrationFrameFor(input, { mode, logo, brand: null }).nodes).toEqual(plain.nodes);
      }
    }
  });

  it("with the logo off, a branded card is the plain card", () => {
    for (const mode of ["identification", "calibration"] as const) {
      expect(calibrationFrameFor(input, { mode, logo: "off", brand: KIT }).nodes).toEqual(calibrationFrameFor(input, { mode, logo: "off" }).nodes);
    }
  });

  it("centres the client's logo on the largest screen, on a primary plate with an accent strip", () => {
    const frame = calibrationFrameFor(input, { mode: "identification", logo: "center", brand: KIT });
    const logo = frame.nodes.find((n) => n.kind === "logo")!;
    expect(logo).toBeDefined();
    if (logo.kind !== "logo") throw new Error("no logo");
    expect(logo).toMatchObject(fitLogo({ x: largest.x, y: largest.y, width: largest.width, height: largest.height }, 4, CARD_LOGO)!);
    expect(logo.x >= largest.x && logo.x + logo.width <= largest.x + largest.width && logo.y >= largest.y && logo.y + logo.height <= largest.y + largest.height).toBe(true);
    const keep = frame.logoKeepOut!;
    const fills = frame.nodes.filter((n) => n.kind === "rect" && n.x === keep.x && n.width === keep.width);
    expect(fills.some((n) => n.kind === "rect" && n.fill === KIT.primary && n.y === keep.y && n.height === keep.height)).toBe(true);
    expect(fills.some((n) => n.kind === "rect" && n.fill === KIT.accent && n.y + n.height === keep.y + keep.height)).toBe(true);
    // Every other colour on the card is one the plain card already uses: references, field and text stay exact.
    const plain = new Set(calibrationFrameFor(input, { mode: "identification", logo: "center" }).nodes.flatMap((n) => ("fill" in n ? [n.fill] : [])));
    const added = new Set(frame.nodes.flatMap((n) => ("fill" in n ? [n.fill] : [])).filter((f) => !plain.has(f)));
    expect([...added].sort()).toEqual([KIT.primary, KIT.accent].sort());
  });

  it("a watermark uses the client's logo over the whole master, with no plate", () => {
    const frame = calibrationFrameFor(input, { mode: "calibration", logo: "watermark", brand: KIT });
    expect(frame.nodes.filter((n) => n.kind === "logo")).toHaveLength(1);
    expect(frame.nodes.some((n) => n.kind === "rect" && (n.fill === KIT.primary || n.fill === KIT.accent))).toBe(false);
  });

  it("the output window gets the kit as JSON and refuses one that isn't normalized", () => {
    expect(parseOutputSettings("calibration-test-card", { mode: "identification", logo: "center", brand: KIT as never })).toEqual({
      id: "calibration-test-card",
      settings: { mode: "identification", logo: "center", brand: KIT },
    });
    expect(() => parseOutputSettings("calibration-test-card", { mode: "identification", logo: "center", brand: { ...KIT, primary: "red" } as never })).toThrow(OutputSourceError);
    expect(() => parseOutputSettings("calibration-test-card", { mode: "identification", logo: "center", brand: { ...KIT, logo: null } as never })).toThrow(OutputSourceError);
    expect(() => parseOutputSettings("calibration-test-card", { mode: "identification", logo: "center", extra: 1 })).toThrow(OutputSourceError);
  });

  it("an export refuses a brand logo that doesn't decode, instead of drawing without it", async () => {
    const env = { prepareCalibration: async () => ({ logo: true, font: true }), depthMaxSize: () => 4096, prepareBrandLogo: async () => false };
    const settings = { mode: "identification", logo: "center", brand: KIT as never };
    await expect(createOutputSource("calibration-test-card", settings, input, env)).rejects.toMatchObject({ code: "ASSET_MISSING" });
    await expect(createOutputSource("calibration-test-card", { ...settings, logo: "off" }, input, env)).resolves.toBeDefined();
  });
});

describe("branded Wall Build", () => {
  const mapping = resolveMapping(threeScreenProject().project);
  const plan = planWallBuild(mapping, DEFAULT_WALL_BUILD);
  const brand = { primary: KIT.primary, accent: KIT.accent, aspect: 4 };
  const images = (list: readonly WallBuildOp[]) => list.filter((o) => o.kind === "image");
  const end = plan.settledTick + FINALE_TICKS;

  it("without a brand, the ops are exactly today's", () => {
    for (const t of [0, 3000, plan.buildTicks, plan.settledTick, end]) expect(wallBuildOps(plan, t, DEFAULT_WALL_BUILD, undefined)).toEqual(wallBuildOps(plan, t, DEFAULT_WALL_BUILD));
  });

  it("builds cabinets in the primary colour, and shows no logo before a wall's workers leave", () => {
    const list = wallBuildOps(plan, plan.buildTicks, DEFAULT_WALL_BUILD, brand);
    const cabinetFills = new Set(list.flatMap((o) => (o.kind === "fill" ? [o.color] : [])));
    expect(cabinetFills.has(placedColor({ color: KIT.primary }, 0, 0))).toBe(true);
    for (const s of plan.screens) expect(cabinetFills.has(placedColor(s, 0, 0)) && s.color !== KIT.primary).toBe(false);
    expect(images(wallBuildOps(plan, 0, DEFAULT_WALL_BUILD, brand))).toHaveLength(0);
    const first = Math.min(...plan.screens.map((s) => s.end + EXIT_TICKS));
    expect(images(wallBuildOps(plan, first - 1, DEFAULT_WALL_BUILD, brand))).toHaveLength(0);
  });

  it("the client's logo is whole on every finished wall, inside it, and then never changes", () => {
    const list = wallBuildOps(plan, end, DEFAULT_WALL_BUILD, brand);
    const shown = images(list);
    expect(shown).toHaveLength(plan.screens.length);
    for (const [i, s] of plan.screens.entries()) {
      const img = shown[i];
      if (img.kind !== "image") throw new Error("not an image");
      expect(img.visible).toBe(img.w);
      expect(img.x >= s.x && img.y >= s.y && img.x + img.w <= s.x + s.width && img.y + img.h <= s.y + s.height).toBe(true);
      expect(Math.abs(img.w / img.h - 4)).toBeLessThan(0.1);
    }
    expect(list.some((o) => o.kind === "fill" && o.color === KIT.accent)).toBe(true);
    for (const later of [1, 600, 36_000]) expect(wallBuildOps(plan, end + later, DEFAULT_WALL_BUILD, brand)).toEqual(list);
    expect(wallBuildOps(plan, end, DEFAULT_WALL_BUILD, brand)).toEqual(list);
  });

  it("the finale is whole pixels, opens then wipes in, and fits the shortest hold (2 s)", () => {
    const screens = plan.screens.map((s) => ({ x: s.x, y: s.y, width: s.width, height: s.height, leaves: s.end + EXIT_TICKS }));
    let last = -1;
    for (let t = screens[0].leaves; t <= screens[0].leaves + FINALE_TICKS; t += 10) {
      const list = finaleOps(screens.slice(0, 1), t, brand);
      for (const o of list) for (const v of [o.x, o.y, o.w, o.h]) expect(Number.isInteger(v)).toBe(true);
      const img = list.find((o) => o.kind === "image");
      const visible = img?.kind === "image" ? img.visible : 0;
      expect(visible).toBeGreaterThanOrEqual(last);
      last = visible;
    }
    expect(plan.settledTick + FINALE_TICKS).toBeLessThanOrEqual(plan.buildTicks + 2 * 600);
  });
});

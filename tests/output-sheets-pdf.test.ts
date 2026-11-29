import { describe, expect, it } from "vitest";
import { CATALOG_CABINETS, catalogProfile } from "@/domain/cabinets";
import { resolveMapping } from "@/engines/mapping";
import * as ops from "@/engines/project-ops";
import { fitText, PdfDocument, pdfDate, textWidth, wrapText } from "@/exports/pdf";
import { cablingSheetPdf, contentSpecPdf, PORT_CAPACITIES } from "@/exports/sheets";
import { festivalMainStage, testContext, threeScreenProject } from "./helpers";

const AT = "2026-11-28T10:00:00.000Z";

async function readPdf(bytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false, isEvalSupported: false, verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  return { numPages: doc.numPages, pages, text: pages.join("\n") };
}

const ascii = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join("");

/** Every xref entry points at its object's header: the file isn't one a reader has to repair. */
function checkXref(bytes: Uint8Array) {
  const s = ascii(bytes);
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)![1]);
  expect(s.slice(start, start + 4)).toBe("xref");
  const [, count] = /xref\n0 (\d+)\n/.exec(s.slice(start))!;
  const entries = s.slice(start).split("\n").slice(3, 2 + Number(count));
  entries.forEach((line, i) => {
    const offset = Number(line.slice(0, 10));
    expect(s.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });
}

describe("PDF writer", () => {
  it("measures Helvetica with Adobe's widths", () => {
    expect(textWidth("0", { size: 10 })).toBeCloseTo(5.56);
    expect(textWidth("W", { size: 1000 })).toBe(944);
    expect(textWidth("×", { size: 1000 })).toBe(584);
  });

  it("fits and wraps text to a width", () => {
    const fitted = fitText("A very long screen name indeed", 50, { size: 8 });
    expect(fitted.endsWith("…")).toBe(true);
    expect(textWidth(fitted, { size: 8 })).toBeLessThanOrEqual(50);
    const lines = wrapText("one two three four five six seven", 40, { size: 8 });
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, { size: 8 })).toBeLessThanOrEqual(40);
  });

  it("writes a valid file with escaped and WinAnsi text", async () => {
    const doc = new PdfDocument({ title: "Test (1)", creationDate: AT });
    doc.addPage().text(40, 40, "Main (left) \\ 1920 × 1080 · 25 °C — ok ✓", { size: 10 });
    const bytes = doc.toBytes();
    checkXref(bytes);
    const pdf = await readPdf(bytes);
    expect(pdf.numPages).toBe(1);
    expect(pdf.text).toContain("Main (left) \\ 1920 × 1080 · 25 °C — ok ?");
  });

  it("is deterministic", () => {
    const { project } = threeScreenProject();
    const mapping = resolveMapping(project);
    expect(contentSpecPdf(project, mapping, { fps: 30, generatedAt: AT }).bytes).toEqual(contentSpecPdf(project, mapping, { fps: 30, generatedAt: AT }).bytes);
  });

  it("formats PDF dates in UTC", () => {
    expect(pdfDate(AT)).toBe("D:20261128100000Z");
    expect(() => pdfDate("yesterday")).toThrow(RangeError);
  });
});

describe("content spec PDF", () => {
  it("prints screens, outputs, slices, fps, codec and file names", async () => {
    const { project } = threeScreenProject();
    const mapping = resolveMapping(project);
    const file = contentSpecPdf(project, mapping, { fps: 30, generatedAt: AT });
    expect(file.filename).toBe("test-show-content-spec-30fps.pdf");
    checkXref(file.bytes);
    const pdf = await readPdf(file.bytes);
    // TODO: aim for one page; today the three-screen project runs to two.
    expect(pdf.numPages).toBeLessThanOrEqual(2);
    for (const s of file.sheet.screens) {
      expect(pdf.text).toContain(s.name);
      expect(pdf.text).toContain(`${s.widthPx} × ${s.heightPx}`);
      expect(pdf.text).toContain(`${s.widthMm} × ${s.heightMm}`);
    }
    expect(pdf.text).toContain("30 fps");
    expect(pdf.text).toContain("H.264");
    for (const f of file.sheet.files) expect(pdf.text).toContain(f.filename);
    expect(pdf.text).toContain(`${mapping.master.width.toLocaleString("en-US")} × ${mapping.master.height.toLocaleString("en-US")} px`);
  });

  it("flows a large project onto more pages, with the page count on each", async () => {
    const project = festivalMainStage();
    const file = contentSpecPdf(project, resolveMapping(project), { fps: 25, generatedAt: AT });
    checkXref(file.bytes);
    const pdf = await readPdf(file.bytes);
    pdf.pages.forEach((p, i) => expect(p).toContain(`Page ${i + 1} of ${pdf.numPages}`));
  });
});

describe("cabling PDF", () => {
  it("prints ports, loads and circuits for the worked example", async () => {
    const bp = CATALOG_CABINETS.find((c) => c.id === "catalog-roe-bp2v2")!;
    const ctx = testContext();
    let project = ops.addCabinet(ops.createProject({ name: "Worked example" }, ctx), catalogProfile(bp));
    project = ops.addScreen(project, { name: "Main", cabinetId: bp.id, columns: 12, rows: 6 }, ctx);
    const file = cablingSheetPdf(project, resolveMapping(project), {
      capacity: PORT_CAPACITIES[0],
      path: "columns",
      start: "top-left",
      volts: 230,
      circuitAmps: 16,
      loadingPercent: 80,
      generatedAt: AT,
    });
    expect(file.filename).toBe("worked-example-cabling-230v-16a.pdf");
    checkXref(file.bytes);
    const pdf = await readPdf(file.bytes);
    expect(pdf.text).toContain("557,568 / 650,000");
    expect(pdf.text).toContain("86 %");
    expect(pdf.text).toContain("13680 W");
    expect(pdf.text).toContain("A1 to F3");
    expect(pdf.text).toContain("not yet checked");
  });

  it("prints unknown, never a number, when power isn't in the catalogue", async () => {
    const { project } = threeScreenProject();
    const file = cablingSheetPdf(project, resolveMapping(project), {
      capacity: PORT_CAPACITIES[0],
      path: "rows",
      start: "bottom-left",
      volts: 120,
      circuitAmps: 20,
      loadingPercent: 80,
      generatedAt: AT,
    });
    const pdf = await readPdf(file.bytes);
    expect(pdf.text).toContain("unknown");
    expect(pdf.text).not.toMatch(/\d W \//);
  });
});

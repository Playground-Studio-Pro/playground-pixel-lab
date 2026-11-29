import { A4_LANDSCAPE, fitText, PdfDocument, type PdfPage, type Rgb, wrapText } from "../pdf";

/**
 * Flowing layout for printed sheets: a cursor that moves down the page and starts a new page when the next block
 * doesn't fit. Every page gets the sheet's header line and a footer with the page count.
 */

export const INK: Rgb = [0.07, 0.08, 0.1];
export const MUTED: Rgb = [0.4, 0.42, 0.46];
export const RULE: Rgb = [0.82, 0.83, 0.86];
export const BAND: Rgb = [0.95, 0.955, 0.965];
export const WARN: Rgb = [0.72, 0.38, 0.02];
export const ACCENT: Rgb = [0.18, 0.44, 0.89];

export const MARGIN = 36;
const FOOTER = 22;

export function hexColor(hex: string | undefined, fallback: Rgb = MUTED): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** `c` mixed toward white by `t` (0 = c, 1 = white). */
export function tint(c: Rgb, t: number): Rgb {
  return [c[0] + (1 - c[0]) * t, c[1] + (1 - c[1]) * t, c[2] + (1 - c[2]) * t];
}

export interface Column {
  readonly header: string;
  /** Share of the table width. */
  readonly width: number;
  readonly align?: "left" | "right";
}

export class SheetWriter {
  readonly doc: PdfDocument;
  page!: PdfPage;
  y = 0;
  readonly width = A4_LANDSCAPE.width - 2 * MARGIN;

  constructor(readonly title: string, readonly subtitle: string, generatedAt: string) {
    this.doc = new PdfDocument({ title, creator: "Playground Pixel Lab", creationDate: generatedAt });
    this.newPage();
  }

  get bottom() {
    return A4_LANDSCAPE.height - MARGIN - FOOTER;
  }

  newPage() {
    this.page = this.doc.addPage(A4_LANDSCAPE);
    this.y = MARGIN;
    if (this.doc.pages.length > 1) {
      this.page.text(MARGIN, this.y + 8, fitText(`${this.title} · ${this.subtitle}`, this.width, { size: 8 }), { size: 8, color: MUTED });
      this.y += 20;
    }
  }

  /** Starts a new page unless `height` points still fit. */
  ensure(height: number) {
    if (this.y + height > this.bottom) this.newPage();
  }

  gap(points = 10) {
    this.y += points;
  }

  heading(text: string) {
    this.ensure(40);
    this.y += 13;
    this.page.text(MARGIN, this.y, text, { size: 10.5, bold: true, color: INK });
    this.y += 5;
    this.page.line(MARGIN, this.y, MARGIN + this.width, this.y, RULE, 0.75);
    this.y += 6;
  }

  paragraph(text: string, opts: { size?: number; color?: Rgb; bold?: boolean; indent?: number } = {}) {
    const size = opts.size ?? 8.5;
    const lead = size * 1.35;
    const indent = opts.indent ?? 0;
    for (const line of wrapText(text, this.width - indent, { size, bold: opts.bold })) {
      this.ensure(lead);
      this.y += lead;
      this.page.text(MARGIN + indent, this.y - lead * 0.25, line, { size, bold: opts.bold, color: opts.color ?? INK });
    }
  }

  /** Label/value pairs in one row of boxes, for the key facts at the top of a sheet. */
  facts(items: readonly (readonly [string, string])[]) {
    const h = 30;
    this.ensure(h + 4);
    const gap = 6;
    const w = (this.width - gap * (items.length - 1)) / items.length;
    items.forEach(([label, value], i) => {
      const x = MARGIN + i * (w + gap);
      this.page.rect(x, this.y, w, h, { fill: BAND });
      this.page.text(x + 8, this.y + 11, fitText(label.toUpperCase(), w - 16, { size: 6.5, bold: true }), { size: 6.5, bold: true, color: MUTED });
      this.page.text(x + 8, this.y + 23, fitText(value, w - 16, { size: 10.5, bold: true }), { size: 10.5, bold: true, color: INK });
    });
    this.y += h + 4;
  }

  /** A table that repeats its header on each new page. Cells are cut with "…" to their column. */
  table(columns: readonly Column[], rows: readonly (readonly string[])[], opts: { size?: number; rowColors?: readonly (Rgb | null)[] } = {}) {
    const size = opts.size ?? 7.5;
    const rowH = size + 6;
    const total = columns.reduce((n, c) => n + c.width, 0);
    const widths = columns.map((c) => (c.width / total) * this.width);
    const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const pad = 4;
    const header = () => {
      this.page.rect(MARGIN, this.y, this.width, rowH, { fill: BAND });
      columns.forEach((c, i) => {
        const text = fitText(c.header, widths[i] - 2 * pad, { size: size - 0.5, bold: true });
        const x = c.align === "right" ? xs[i] + widths[i] - pad : xs[i] + pad;
        this.page.text(x, this.y + rowH - 4.5, text, { size: size - 0.5, bold: true, color: MUTED, align: c.align ?? "left" });
      });
      this.y += rowH;
    };
    this.ensure(rowH * 2);
    header();
    rows.forEach((row, r) => {
      if (this.y + rowH > this.bottom) {
        this.newPage();
        header();
      }
      const swatch = opts.rowColors?.[r];
      if (swatch) this.page.rect(MARGIN, this.y + 2, 2.5, rowH - 4, { fill: swatch });
      row.forEach((cell, i) => {
        const c = columns[i];
        const text = fitText(cell, widths[i] - 2 * pad - (i === 0 && swatch ? 3 : 0), { size });
        const x = c.align === "right" ? xs[i] + widths[i] - pad : xs[i] + pad + (i === 0 && swatch ? 3 : 0);
        this.page.text(x, this.y + rowH - 4.5, text, { size, color: INK, align: c.align ?? "left" });
      });
      this.y += rowH;
      this.page.line(MARGIN, this.y, MARGIN + this.width, this.y, RULE, 0.4);
    });
  }

  /** Writes page footers and returns the file. */
  finish(): Uint8Array {
    const n = this.doc.pages.length;
    this.doc.pages.forEach((page, i) => {
      const y = A4_LANDSCAPE.height - MARGIN + 6;
      page.line(MARGIN, y - 12, MARGIN + this.width, y - 12, RULE, 0.5);
      page.text(MARGIN, y, fitText(`Playground Pixel Lab · ${this.title}`, this.width - 80, { size: 7 }), { size: 7, color: MUTED });
      page.text(MARGIN + this.width, y, `Page ${i + 1} of ${n}`, { size: 7, color: MUTED, align: "right" });
    });
    return this.doc.toBytes();
  }
}


/**
 * A minimal PDF 1.4 writer: pages of text, lines and rectangles in the 14 standard fonts' Helvetica, so no font is
 * embedded and no dependency is needed. Pure: the same calls give the same bytes.
 *
 * Coordinates are PDF points (1/72 in) from the page's top-left, y down, and are converted to PDF's bottom-left
 * origin on write. Text is WinAnsi (cp1252): characters outside it print as "?".
 */

export type Rgb = readonly [number, number, number];

export interface TextStyle {
  readonly size: number;
  readonly bold?: boolean;
  readonly color?: Rgb;
  readonly align?: "left" | "right" | "center";
}

export const A4_LANDSCAPE = { width: 842, height: 595 } as const;

/** Helvetica advance widths, per 1000 units of font size, for ASCII 32–126 (Adobe's standard metrics). */
// prettier-ignore
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
// prettier-ignore
const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/** cp1252 bytes 0x80–0x9F that differ from Latin-1, with their widths (regular, bold). */
const CP1252: Readonly<Record<string, readonly [number, number, number]>> = {
  "€": [0x80, 556, 556],
  "…": [0x85, 1000, 1000],
  "‘": [0x91, 222, 278],
  "’": [0x92, 222, 278],
  "“": [0x93, 333, 500],
  "”": [0x94, 333, 500],
  "•": [0x95, 350, 350],
  "–": [0x96, 556, 556],
  "—": [0x97, 1000, 1000],
};
/** Latin-1 symbols the sheets use, with their widths (regular, bold). */
const LATIN1: Readonly<Record<string, readonly [number, number]>> = {
  " ": [278, 278],
  "°": [400, 400],
  "±": [584, 584],
  "µ": [556, 611],
  "·": [278, 278],
  "×": [584, 584],
  "÷": [584, 584],
  "²": [333, 333],
};

/** One character as a WinAnsi byte, and its width in 1/1000 em. */
function glyph(ch: string, bold: boolean): [number, number] {
  const code = ch.charCodeAt(0);
  const table = bold ? HELVETICA_BOLD : HELVETICA;
  if (code >= 32 && code <= 126) return [code, table[code - 32]];
  const special = CP1252[ch];
  if (special) return [special[0], special[bold ? 2 : 1]];
  if (code >= 0xa0 && code <= 0xff) {
    const known = LATIN1[ch];
    if (known) return [code, known[bold ? 1 : 0]];
    // An accented letter is as wide as its base letter in Helvetica.
    const base = ch.normalize("NFD").charCodeAt(0);
    return [code, base >= 32 && base <= 126 ? table[base - 32] : 556];
  }
  return [63, table[63 - 32]]; // "?"
}

export function textWidth(text: string, style: Pick<TextStyle, "size" | "bold">): number {
  let units = 0;
  for (const ch of text) units += glyph(ch, !!style.bold)[1];
  return (units * style.size) / 1000;
}

/** The longest start of `text` that fits `width`, with "…" when cut. */
export function fitText(text: string, width: number, style: Pick<TextStyle, "size" | "bold">): string {
  if (textWidth(text, style) <= width) return text;
  const chars = [...text];
  while (chars.length && textWidth(chars.join("") + "…", style) > width) chars.pop();
  return chars.length ? chars.join("") + "…" : "";
}

/** Words of `text` broken into lines of at most `width`. A word longer than a line is cut with "…". */
export function wrapText(text: string, width: number, style: Pick<TextStyle, "size" | "bold">): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, style) <= width) line = next;
    else {
      if (line) lines.push(line);
      line = fitText(word, width, style);
    }
  }
  if (line) lines.push(line);
  return lines;
}

const num = (n: number) => {
  if (!Number.isFinite(n)) throw new RangeError(`PDF numbers must be finite, got ${n}.`);
  const s = (Math.round(n * 1000) / 1000).toFixed(3).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
};
const color = (c: Rgb) => c.map((v) => num(v)).join(" ");

function encodeText(text: string, bold: boolean): string {
  let out = "";
  for (const ch of text) {
    const byte = glyph(ch, bold)[0];
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) out += "\\" + String.fromCharCode(byte);
    else if (byte < 32 || byte > 126) out += "\\" + byte.toString(8).padStart(3, "0");
    else out += String.fromCharCode(byte);
  }
  return out;
}

export class PdfPage {
  private readonly ops: string[] = [];
  constructor(readonly width: number, readonly height: number) {}

  private y(top: number) {
    return this.height - top;
  }

  /** Text with its baseline at `y`. */
  text(x: number, y: number, text: string, style: TextStyle): this {
    const w = style.align && style.align !== "left" ? textWidth(text, style) : 0;
    const left = style.align === "right" ? x - w : style.align === "center" ? x - w / 2 : x;
    this.ops.push(`BT /${style.bold ? "F2" : "F1"} ${num(style.size)} Tf ${color(style.color ?? [0, 0, 0])} rg ${num(left)} ${num(this.y(y))} Td (${encodeText(text, !!style.bold)}) Tj ET`);
    return this;
  }

  rect(x: number, y: number, width: number, height: number, paint: { fill?: Rgb; stroke?: Rgb; lineWidth?: number }): this {
    const parts = [`${num(x)} ${num(this.y(y + height))} ${num(width)} ${num(height)} re`];
    this.ops.push(this.paint(parts.join(" "), paint));
    return this;
  }

  /** An open polyline, or closed when `close` is set. */
  path(points: readonly (readonly [number, number])[], paint: { fill?: Rgb; stroke?: Rgb; lineWidth?: number; close?: boolean; dash?: readonly number[] }): this {
    if (points.length < 2) return this;
    const [first, ...rest] = points;
    const d = [`${num(first[0])} ${num(this.y(first[1]))} m`, ...rest.map(([x, y]) => `${num(x)} ${num(this.y(y))} l`)];
    if (paint.close) d.push("h");
    const dash = paint.dash ? `[${paint.dash.map(num).join(" ")}] 0 d ` : "";
    this.ops.push(`q ${dash}${this.paint(d.join(" "), paint)} Q`);
    return this;
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: Rgb, lineWidth = 0.5): this {
    return this.path([[x1, y1], [x2, y2]], { stroke, lineWidth });
  }

  private paint(path: string, p: { fill?: Rgb; stroke?: Rgb; lineWidth?: number }) {
    const pre = [p.fill ? `${color(p.fill)} rg` : "", p.stroke ? `${color(p.stroke)} RG ${num(p.lineWidth ?? 0.5)} w` : ""].filter(Boolean).join(" ");
    const op = p.fill && p.stroke ? "B" : p.fill ? "f" : "S";
    return `${pre} ${path} ${op}`.trim();
  }

  content(): string {
    return this.ops.join("\n");
  }
}

export class PdfDocument {
  readonly pages: PdfPage[] = [];
  constructor(readonly info: { title: string; creator?: string; creationDate?: string }) {}

  addPage(size: { width: number; height: number } = A4_LANDSCAPE): PdfPage {
    const page = new PdfPage(size.width, size.height);
    this.pages.push(page);
    return page;
  }

  /** The file. Every byte is below 256, so string length is byte length. */
  toBytes(): Uint8Array {
    if (!this.pages.length) throw new Error("A PDF needs at least one page.");
    const objects: string[] = [];
    const add = (body: string) => objects.push(body) && objects.length;
    const catalog = add("");
    const pagesId = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const pageIds = this.pages.map((page) => {
      const stream = page.content();
      const contents = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${contents} 0 R >>`);
    });
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
    const infoParts = [`/Title (${encodeText(this.info.title, false)})`, `/Producer (Playground Pixel Lab)`];
    if (this.info.creator) infoParts.push(`/Creator (${encodeText(this.info.creator, false)})`);
    if (this.info.creationDate) infoParts.push(`/CreationDate (${pdfDate(this.info.creationDate)})`);
    const info = add(`<< ${infoParts.join(" ")} >>`);

    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) {
      const c = out.charCodeAt(i);
      if (c > 255) throw new Error("Internal: a PDF byte above 255.");
      bytes[i] = c;
    }
    return bytes;
  }
}

/** ISO 8601 → PDF date `D:YYYYMMDDHHmmSSZ`, in UTC. */
export function pdfDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso);
  if (!m) throw new RangeError(`Not an ISO 8601 time: ${iso}.`);
  return `D:${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}${m[6]}Z`;
}

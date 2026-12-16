export const PDF_PAGE_WIDTH = 612;
export const PDF_PAGE_HEIGHT = 792;
export const PDF_MARGIN_X = 40;
export const PDF_CONTENT_WIDTH = PDF_PAGE_WIDTH - PDF_MARGIN_X * 2;
export const PDF_TOP_Y = PDF_PAGE_HEIGHT - 40;
export const PDF_BOTTOM_MARGIN = 48;

export type PdfFontKey = 'F1' | 'F2' | 'F3';
export type PdfRgb = [number, number, number];

export const PDF_COLORS = {
  dark: [0.06, 0.09, 0.16] as PdfRgb,
  ink: [0.1, 0.13, 0.2] as PdfRgb,
  muted: [0.39, 0.45, 0.54] as PdfRgb,
  border: [0.82, 0.85, 0.9] as PdfRgb,
  surface: [0.96, 0.97, 0.98] as PdfRgb,
  zebraRow: [0.985, 0.988, 0.992] as PdfRgb,
  white: [1, 1, 1] as PdfRgb,
  accent: [0.14, 0.39, 0.92] as PdfRgb,
  green: [0.09, 0.56, 0.3] as PdfRgb,
  amber: [0.82, 0.47, 0.04] as PdfRgb,
  red: [0.78, 0.16, 0.16] as PdfRgb,
} as const;

export function toPdfAscii(input: string): string {
  return (input || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00b7/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e]/g, '?');
}

export function escapePdfText(input: string): string {
  return toPdfAscii(input).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function truncatePdfText(input: string, maxChars: number): string {
  const clean = toPdfAscii(input);
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 3) return clean.slice(0, maxChars);
  return `${clean.slice(0, maxChars - 3)}...`;
}

function fmtColor(rgb: PdfRgb): string {
  return `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)}`;
}

/**
 * Zero-dependency spec-compliant PDF 1.4 multi-page document builder.
 */
export class SimplePdfDocument {
  private pages: string[][] = [];
  private currentOps: string[] = [];
  public y = PDF_TOP_Y;

  constructor() {
    this.startNewPage();
  }

  public get pageCount(): number {
    return this.pages.length;
  }

  public startNewPage(): void {
    this.currentOps = [];
    this.pages.push(this.currentOps);
    this.y = PDF_TOP_Y;
  }

  public ensureSpace(requiredHeight: number): void {
    if (this.y - requiredHeight < PDF_BOTTOM_MARGIN) {
      this.startNewPage();
    }
  }

  public rectFill(x: number, yBottom: number, w: number, h: number, color: PdfRgb): void {
    this.currentOps.push(
      `q ${fmtColor(color)} rg ${x.toFixed(1)} ${yBottom.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f Q`,
    );
  }

  public rectStroke(x: number, yBottom: number, w: number, h: number, color: PdfRgb, lineWidth = 0.7): void {
    this.currentOps.push(
      `q ${lineWidth.toFixed(2)} w ${fmtColor(color)} RG ${x.toFixed(1)} ${yBottom.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S Q`,
    );
  }

  public line(x1: number, y1: number, x2: number, y2: number, color: PdfRgb, lineWidth = 0.7): void {
    this.currentOps.push(
      `q ${lineWidth.toFixed(2)} w ${fmtColor(color)} RG ${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S Q`,
    );
  }

  public text(
    str: string,
    x: number,
    y: number,
    options: { font?: PdfFontKey; size?: number; color?: PdfRgb } = {},
  ): void {
    const font = options.font || 'F1';
    const size = options.size || 9;
    const color = options.color || PDF_COLORS.ink;
    this.currentOps.push(
      `BT /${font} ${size} Tf ${fmtColor(color)} rg 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${escapePdfText(str)}) Tj ET`,
    );
  }

  public sectionHeading(title: string): void {
    this.ensureSpace(28);
    this.y -= 8;
    this.text(title.toUpperCase(), PDF_MARGIN_X, this.y, { font: 'F2', size: 9.5, color: PDF_COLORS.dark });
    this.line(PDF_MARGIN_X, this.y - 4, PDF_PAGE_WIDTH - PDF_MARGIN_X, this.y - 4, PDF_COLORS.border, 0.9);
    this.y -= 16;
  }

  public serialize(footerText: string): Uint8Array {
    const totalPages = this.pages.length;
    this.pages.forEach((ops, idx) => {
      ops.push(
        `q 0.5 w ${fmtColor(PDF_COLORS.border)} RG ${PDF_MARGIN_X.toFixed(1)} 34.0 m ${(PDF_PAGE_WIDTH - PDF_MARGIN_X).toFixed(1)} 34.0 l S Q`,
      );
      ops.push(
        `BT /F1 7.5 Tf ${fmtColor(PDF_COLORS.muted)} rg 1 0 0 1 ${PDF_MARGIN_X.toFixed(1)} 22.0 Tm (${escapePdfText(footerText)}) Tj ET`,
      );
      const pageLabel = `Page ${idx + 1} of ${totalPages}`;
      ops.push(
        `BT /F1 7.5 Tf ${fmtColor(PDF_COLORS.muted)} rg 1 0 0 1 ${(PDF_PAGE_WIDTH - PDF_MARGIN_X - 58).toFixed(1)} 22.0 Tm (${escapePdfText(pageLabel)}) Tj ET`,
      );
    });

    // Objects:
    // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, 5: F3 Courier
    // Then for each page i: (6 + 2*i) = Page object, (7 + 2*i) = Content stream object
    const objects: string[] = [];
    const pageObjIds: number[] = [];

    for (let i = 0; i < totalPages; i++) {
      pageObjIds.push(6 + i * 2);
    }

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push(
      `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`,
    );
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
    objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n');

    const encoder = new TextEncoder();

    for (let i = 0; i < totalPages; i++) {
      const pageId = 6 + i * 2;
      const contentId = 7 + i * 2;
      const streamBody = `${this.pages[i].join('\n')}\n`;
      const streamByteLength = encoder.encode(streamBody).length;

      objects.push(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_WIDTH} ${PDF_PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
      );
      objects.push(
        `${contentId} 0 obj\n<< /Length ${streamByteLength} >>\nstream\n${streamBody}endstream\nendobj\n`,
      );
    }

    const chunks: Uint8Array[] = [];
    const offsets: number[] = [0];
    let currentOffset = 0;

    const pushAscii = (str: string) => {
      const bytes = encoder.encode(str);
      chunks.push(bytes);
      currentOffset += bytes.length;
    };

    pushAscii('%PDF-1.4\n%\x25\x25PrismQA\n');
    for (const obj of objects) {
      offsets.push(currentOffset);
      pushAscii(obj);
    }

    const xrefOffset = currentOffset;
    const objectCount = objects.length + 1;
    let xref = `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objectCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    pushAscii(xref);

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of chunks) {
      out.set(chunk, pos);
      pos += chunk.length;
    }
    return out;
  }
}

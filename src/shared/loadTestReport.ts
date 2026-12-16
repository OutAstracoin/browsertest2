import type { LoadTestRunSummary } from './types';

function slugifyFilenamePart(input: string): string {
  const slug = (input || 'load-test-report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'load-test-report';
}

export function buildLoadTestReportFilename(
  suiteName: string,
  ext: 'csv' | 'pdf',
  timestampIso = new Date().toISOString(),
): string {
  const safeSlug = slugifyFilenamePart(suiteName);
  const stamp = timestampIso.replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
  return `prismqa-loadtest-${safeSlug}-${stamp}.${ext}`;
}

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Neutralize spreadsheet formula injection (=, +, -, @, tab) on non-numeric strings.
  const isNumeric = typeof value === 'number' && Number.isFinite(value);
  const safe = !isNumeric && /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function csvRow(cells: unknown[]): string {
  return cells.map((cell) => sanitizeCsvCell(cell)).join(',');
}

function formatPct(part: number, total: number): string {
  if (!total || total <= 0) return '0.0';
  return ((part / total) * 100).toFixed(1);
}

export function buildLoadTestCsvReport(summary: LoadTestRunSummary): string {
  const lines: string[] = [];
  const total = summary.completedRequests;
  const peakRps = summary.peakRps ?? summary.requestsPerSec;

  lines.push(csvRow(['Section', 'Field', 'Value']));
  const metadataRows: Array<[string, string | number]> = [
    ['Run ID', summary.id],
    ['Suite Name', summary.suiteName],
    ['Status', summary.status],
    ['Phase', summary.phase ?? summary.status],
    ['Started At', summary.startedAt],
    ['Ended At', summary.endedAt || ''],
    ['Elapsed (s)', Number((summary.elapsedMs / 1000).toFixed(2))],
    ['Concurrency (Workers)', summary.concurrency],
    ['Ramp-Up (s)', summary.rampUpSec ?? 0],
    ['Planned Requests', summary.plannedRequests],
    ['Completed Requests', summary.completedRequests],
    ['Success 2xx', summary.success2xx],
    ['Success Rate (%)', Number(formatPct(summary.success2xx, total))],
    ['Redirect 3xx', summary.redirect3xx],
    ['Client Error 4xx', summary.clientError4xx],
    ['Rate Limited 429', summary.rateLimited429],
    ['Server Error 5xx', summary.serverError5xx],
    ['Network Errors', summary.networkErrors],
    ['Avg Throughput (req/s)', Number(summary.requestsPerSec.toFixed(1))],
    ['Peak Throughput (req/s)', Number(peakRps.toFixed(1))],
    ['Min Latency (ms)', summary.minMs],
    ['Avg Latency (ms)', summary.avgMs],
    ['p50 Latency (ms)', summary.p50Ms],
    ['p95 Latency (ms)', summary.p95Ms],
    ['p99 Latency (ms)', summary.p99Ms],
    ['Max Latency (ms)', summary.maxMs],
  ];

  for (const [field, value] of metadataRows) {
    lines.push(csvRow(['Summary', field, value]));
  }

  lines.push('');
  lines.push(csvRow(['HTTP Status Breakdown']));
  lines.push(csvRow(['Status Code', 'Count', 'Share (%)']));
  const statusEntries = Object.entries(summary.statusCounts || {}).sort((a, b) => b[1] - a[1]);
  for (const [code, count] of statusEntries) {
    lines.push(csvRow([code, count, Number(formatPct(count, total))]));
  }

  lines.push('');
  lines.push(csvRow(['Latency Distribution']));
  lines.push(csvRow(['Bucket', 'Count', 'Share (%)']));
  for (const bucket of summary.latencyBuckets || []) {
    lines.push(csvRow([bucket.label, bucket.count, Number(formatPct(bucket.count, total))]));
  }

  lines.push('');
  lines.push(csvRow(['Per-Endpoint Performance']));
  lines.push(csvRow(['Method', 'URL', 'Requests', '2xx OK', '429 Limited', 'Errors', 'Avg (ms)', 'p95 (ms)', 'Max (ms)']));
  for (const ep of summary.endpointStats || []) {
    lines.push(
      csvRow([
        ep.method,
        ep.url,
        ep.count,
        ep.success2xx,
        ep.rateLimited429,
        ep.errors,
        ep.avgMs,
        ep.p95Ms,
        ep.maxMs,
      ]),
    );
  }

  lines.push('');
  lines.push(csvRow(['Throughput Time-Series']));
  lines.push(
    csvRow([
      'Offset (s)',
      'Label',
      'Total RPS',
      'Success RPS',
      '429 RPS',
      'Error RPS',
      'Avg (ms)',
      'p95 (ms)',
      'Active Workers',
      'Samples',
    ]),
  );
  for (const pt of summary.timeseries || []) {
    lines.push(
      csvRow([
        pt.offsetSec,
        pt.label,
        pt.rps,
        pt.successRps,
        pt.rateLimitedRps,
        pt.errorRps,
        pt.avgMs,
        pt.p95Ms,
        pt.activeWorkers,
        pt.sampleCount,
      ]),
    );
  }

  lines.push('');
  lines.push(csvRow(['Recent Request Samples']));
  lines.push(
    csvRow([
      'Seq',
      'Timestamp',
      'Elapsed (ms)',
      'Method',
      'URL',
      'Status',
      'Duration (ms)',
      'Size (B)',
      'Rate Limited',
      'Retry-After',
      'Error',
    ]),
  );
  for (const s of summary.recentSamples || []) {
    lines.push(
      csvRow([
        s.seq,
        s.timestamp,
        s.elapsedMs ?? '',
        s.method,
        s.url,
        s.status,
        s.durationMs,
        s.sizeBytes,
        s.rateLimited ? 'yes' : 'no',
        s.retryAfter || '',
        s.error || '',
      ]),
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}

// --- Zero-Dependency Spec-Compliant PDF 1.4 Report Builder ---

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const TOP_Y = PAGE_HEIGHT - 40;
const BOTTOM_MARGIN = 48;

type PdfFontKey = 'F1' | 'F2' | 'F3';
type Rgb = [number, number, number];

const COLOR_DARK: Rgb = [0.06, 0.09, 0.16];
const COLOR_INK: Rgb = [0.1, 0.13, 0.2];
const COLOR_MUTED: Rgb = [0.39, 0.45, 0.54];
const COLOR_BORDER: Rgb = [0.82, 0.85, 0.9];
const COLOR_SURFACE: Rgb = [0.96, 0.97, 0.98];
const COLOR_WHITE: Rgb = [1, 1, 1];
const COLOR_ACCENT: Rgb = [0.14, 0.39, 0.92];
const COLOR_GREEN: Rgb = [0.09, 0.56, 0.3];
const COLOR_AMBER: Rgb = [0.82, 0.47, 0.04];
const COLOR_RED: Rgb = [0.78, 0.16, 0.16];

function toPdfAscii(input: string): string {
  return (input || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00b7/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e]/g, '?');
}

function escapePdfText(input: string): string {
  return toPdfAscii(input).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function truncateText(input: string, maxChars: number): string {
  const clean = toPdfAscii(input);
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 3) return clean.slice(0, maxChars);
  return `${clean.slice(0, maxChars - 3)}...`;
}

function fmtColor(rgb: Rgb): string {
  return `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)}`;
}

class SimplePdfDocument {
  private pages: string[][] = [];
  private currentOps: string[] = [];
  public y = TOP_Y;

  constructor() {
    this.startNewPage();
  }

  public startNewPage(): void {
    this.currentOps = [];
    this.pages.push(this.currentOps);
    this.y = TOP_Y;
  }

  public ensureSpace(requiredHeight: number): void {
    if (this.y - requiredHeight < BOTTOM_MARGIN) {
      this.startNewPage();
    }
  }

  public rectFill(x: number, yBottom: number, w: number, h: number, color: Rgb): void {
    this.currentOps.push(
      `q ${fmtColor(color)} rg ${x.toFixed(1)} ${yBottom.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f Q`,
    );
  }

  public rectStroke(x: number, yBottom: number, w: number, h: number, color: Rgb, lineWidth = 0.7): void {
    this.currentOps.push(
      `q ${lineWidth.toFixed(2)} w ${fmtColor(color)} RG ${x.toFixed(1)} ${yBottom.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S Q`,
    );
  }

  public line(x1: number, y1: number, x2: number, y2: number, color: Rgb, lineWidth = 0.7): void {
    this.currentOps.push(
      `q ${lineWidth.toFixed(2)} w ${fmtColor(color)} RG ${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S Q`,
    );
  }

  public text(
    str: string,
    x: number,
    y: number,
    options: { font?: PdfFontKey; size?: number; color?: Rgb } = {},
  ): void {
    const font = options.font || 'F1';
    const size = options.size || 9;
    const color = options.color || COLOR_INK;
    this.currentOps.push(
      `BT /${font} ${size} Tf ${fmtColor(color)} rg 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${escapePdfText(str)}) Tj ET`,
    );
  }

  public sectionHeading(title: string): void {
    this.ensureSpace(28);
    this.y -= 8;
    this.text(title.toUpperCase(), MARGIN_X, this.y, { font: 'F2', size: 9.5, color: COLOR_DARK });
    this.line(MARGIN_X, this.y - 4, PAGE_WIDTH - MARGIN_X, this.y - 4, COLOR_BORDER, 0.9);
    this.y -= 16;
  }

  public serialize(generatedAt: string): Uint8Array {
    // Stamp footers on every page before assembling PDF objects.
    const totalPages = this.pages.length;
    const footerStamp = truncateText(generatedAt, 28);
    this.pages.forEach((ops, idx) => {
      ops.push(
        `q 0.5 w ${fmtColor(COLOR_BORDER)} RG ${MARGIN_X.toFixed(1)} 34.0 m ${(PAGE_WIDTH - MARGIN_X).toFixed(1)} 34.0 l S Q`,
      );
      ops.push(
        `BT /F1 7.5 Tf ${fmtColor(COLOR_MUTED)} rg 1 0 0 1 ${MARGIN_X.toFixed(1)} 22.0 Tm (${escapePdfText(`PrismQA Load Testing Workbench Report | Generated ${footerStamp}`)}) Tj ET`,
      );
      const pageLabel = `Page ${idx + 1} of ${totalPages}`;
      ops.push(
        `BT /F1 7.5 Tf ${fmtColor(COLOR_MUTED)} rg 1 0 0 1 ${(PAGE_WIDTH - MARGIN_X - 58).toFixed(1)} 22.0 Tm (${escapePdfText(pageLabel)}) Tj ET`,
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
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
      );
      objects.push(
        `${contentId} 0 obj\n<< /Length ${streamByteLength} >>\nstream\n${streamBody}endstream\nendobj\n`,
      );
    }

    const chunks: Uint8Array[] = [];
    const offsets: number[] = [0]; // Object 0 free entry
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

export function buildLoadTestPdfReport(
  summary: LoadTestRunSummary,
  options: { generatedAt?: string } = {},
): Uint8Array {
  const generatedAt = options.generatedAt || new Date().toISOString();
  const doc = new SimplePdfDocument();
  const total = summary.completedRequests;
  const peakRps = summary.peakRps ?? summary.requestsPerSec;
  const successPct = formatPct(summary.success2xx, total);

  // Header Banner
  const bannerHeight = 56;
  const bannerBottom = doc.y - bannerHeight;
  doc.rectFill(MARGIN_X, bannerBottom, CONTENT_WIDTH, bannerHeight, COLOR_DARK);
  doc.text('LOAD TESTING WORKBENCH REPORT', MARGIN_X + 14, bannerBottom + 36, {
    font: 'F2',
    size: 13,
    color: COLOR_WHITE,
  });
  doc.text(truncateText(summary.suiteName, 58), MARGIN_X + 14, bannerBottom + 18, {
    font: 'F1',
    size: 9.5,
    color: [0.8, 0.86, 0.94],
  });
  const statusUpper = (summary.status || 'completed').toUpperCase();
  const statusColor: Rgb =
    summary.status === 'aborted' ? [0.98, 0.75, 0.25] : [0.35, 0.87, 0.56];
  doc.text(`STATUS: ${statusUpper}`, PAGE_WIDTH - MARGIN_X - 130, bannerBottom + 36, {
    font: 'F2',
    size: 8.5,
    color: statusColor,
  });
  doc.text(`Run: ${truncateText(summary.id, 20)}`, PAGE_WIDTH - MARGIN_X - 130, bannerBottom + 18, {
    font: 'F3',
    size: 7.5,
    color: [0.75, 0.81, 0.9],
  });
  doc.y = bannerBottom - 12;

  // 4-Column KPI Summary Row
  const kpiGap = 8;
  const kpiW = (CONTENT_WIDTH - kpiGap * 3) / 4;
  const kpiH = 54;
  const kpiBottom = doc.y - kpiH;

  const kpis: Array<{ label: string; value: string; sub: string; color: Rgb }> = [
    {
      label: 'THROUGHPUT',
      value: `${summary.requestsPerSec.toFixed(1)} req/s`,
      sub: `Peak ${peakRps.toFixed(1)} req/s`,
      color: COLOR_ACCENT,
    },
    {
      label: 'P95 LATENCY',
      value: `${summary.p95Ms} ms`,
      sub: `p50 ${summary.p50Ms} | p99 ${summary.p99Ms} ms`,
      color: COLOR_INK,
    },
    {
      label: '2XX RESPONSES',
      value: `${summary.success2xx}`,
      sub: `${successPct}% of ${total} req`,
      color: COLOR_GREEN,
    },
    {
      label: '429 & ERRORS',
      value: `${summary.rateLimited429} / ${summary.serverError5xx + summary.networkErrors}`,
      sub: `429 limited | 5xx+net err`,
      color: summary.rateLimited429 + summary.serverError5xx + summary.networkErrors > 0 ? COLOR_AMBER : COLOR_MUTED,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = MARGIN_X + idx * (kpiW + kpiGap);
    doc.rectFill(x, kpiBottom, kpiW, kpiH, COLOR_SURFACE);
    doc.rectStroke(x, kpiBottom, kpiW, kpiH, COLOR_BORDER, 0.7);
    doc.text(kpi.label, x + 8, kpiBottom + 40, { font: 'F2', size: 7, color: COLOR_MUTED });
    doc.text(kpi.value, x + 8, kpiBottom + 23, { font: 'F2', size: 12, color: kpi.color });
    doc.text(truncateText(kpi.sub, 24), x + 8, kpiBottom + 9, { font: 'F3', size: 7, color: COLOR_MUTED });
  });
  doc.y = kpiBottom - 12;

  // Configuration Metadata Strip
  const metaH = 34;
  const metaBottom = doc.y - metaH;
  doc.rectStroke(MARGIN_X, metaBottom, CONTENT_WIDTH, metaH, COLOR_BORDER, 0.7);
  doc.text(
    `Concurrency: ${summary.concurrency} workers  |  Ramp-Up: ${summary.rampUpSec ?? 0}s  |  Elapsed: ${(summary.elapsedMs / 1000).toFixed(2)}s  |  Completed: ${summary.completedRequests}/${summary.plannedRequests}`,
    MARGIN_X + 10,
    metaBottom + 21,
    { font: 'F3', size: 7.5, color: COLOR_INK },
  );
  doc.text(
    `Started: ${truncateText(summary.startedAt, 26)}  |  Latency: min ${summary.minMs}ms | avg ${summary.avgMs}ms | max ${summary.maxMs}ms`,
    MARGIN_X + 10,
    metaBottom + 8,
    { font: 'F3', size: 7.5, color: COLOR_MUTED },
  );
  doc.y = metaBottom - 10;

  // Two-column Status Breakdown + Latency Distribution
  doc.sectionHeading('HTTP Status Breakdown & Latency Distribution');
  const statusEntries = Object.entries(summary.statusCounts || {}).sort((a, b) => b[1] - a[1]);
  const buckets = summary.latencyBuckets || [];
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));
  const rowCount = Math.max(statusEntries.length, buckets.length, 1);
  doc.ensureSpace(rowCount * 15 + 16);

  const leftX = MARGIN_X;
  const rightX = MARGIN_X + CONTENT_WIDTH / 2 + 10;
  const colW = CONTENT_WIDTH / 2 - 10;
  const startY = doc.y;

  // Left: Status Codes
  if (statusEntries.length === 0) {
    doc.text('No status codes recorded.', leftX, startY, { font: 'F1', size: 8, color: COLOR_MUTED });
  } else {
    statusEntries.slice(0, 8).forEach(([code, count], i) => {
      const rowY = startY - i * 15;
      const pct = total > 0 ? count / total : 0;
      const barColor: Rgb =
        code === '429'
          ? COLOR_AMBER
          : code === 'ERR' || code.startsWith('5')
            ? COLOR_RED
            : code.startsWith('2')
              ? COLOR_GREEN
              : COLOR_ACCENT;
      doc.text(truncateText(code, 8), leftX, rowY, { font: 'F2', size: 8, color: barColor });
      const barX = leftX + 46;
      const barMaxW = colW - 110;
      doc.rectFill(barX, rowY - 1, barMaxW, 7, COLOR_SURFACE);
      if (count > 0) {
        doc.rectFill(barX, rowY - 1, Math.max(3, barMaxW * pct), 7, barColor);
      }
      doc.text(`${count} (${formatPct(count, total)}%)`, barX + barMaxW + 6, rowY, {
        font: 'F3',
        size: 7.5,
        color: COLOR_INK,
      });
    });
  }

  // Right: Latency Histogram
  if (buckets.length === 0) {
    doc.text('No latency samples recorded.', rightX, startY, { font: 'F1', size: 8, color: COLOR_MUTED });
  } else {
    buckets.forEach((b, i) => {
      const rowY = startY - i * 15;
      const ratio = b.count / maxBucket;
      doc.text(truncateText(b.label, 11), rightX, rowY, { font: 'F3', size: 7.5, color: COLOR_MUTED });
      const barX = rightX + 60;
      const barMaxW = colW - 104;
      doc.rectFill(barX, rowY - 1, barMaxW, 7, COLOR_SURFACE);
      if (b.count > 0) {
        doc.rectFill(barX, rowY - 1, Math.max(3, barMaxW * ratio), 7, COLOR_ACCENT);
      }
      doc.text(String(b.count), barX + barMaxW + 6, rowY, { font: 'F3', size: 7.5, color: COLOR_INK });
    });
  }

  doc.y = startY - Math.max(Math.min(statusEntries.length, 8), buckets.length, 1) * 15 - 10;

  // Per-Endpoint Performance Table
  doc.sectionHeading('Per-Endpoint Performance');
  const epHeaders = [
    { label: 'METHOD', x: MARGIN_X + 4 },
    { label: 'ENDPOINT URL', x: MARGIN_X + 48 },
    { label: 'REQ', x: MARGIN_X + 296 },
    { label: '2XX', x: MARGIN_X + 332 },
    { label: '429', x: MARGIN_X + 368 },
    { label: 'ERR', x: MARGIN_X + 404 },
    { label: 'AVG', x: MARGIN_X + 436 },
    { label: 'P95', x: MARGIN_X + 472 },
    { label: 'MAX', x: MARGIN_X + 506 },
  ];

  const drawEndpointHeader = () => {
    doc.ensureSpace(28);
    doc.rectFill(MARGIN_X, doc.y - 4, CONTENT_WIDTH, 15, COLOR_SURFACE);
    doc.rectStroke(MARGIN_X, doc.y - 4, CONTENT_WIDTH, 15, COLOR_BORDER, 0.5);
    epHeaders.forEach((h) => doc.text(h.label, h.x, doc.y, { font: 'F2', size: 7, color: COLOR_MUTED }));
    doc.y -= 16;
  };

  drawEndpointHeader();
  if (!summary.endpointStats || summary.endpointStats.length === 0) {
    doc.text('No endpoint statistics recorded.', MARGIN_X + 4, doc.y, { font: 'F1', size: 8, color: COLOR_MUTED });
    doc.y -= 14;
  } else {
    summary.endpointStats.forEach((ep, idx) => {
      if (doc.y - 14 < BOTTOM_MARGIN) {
        doc.startNewPage();
        drawEndpointHeader();
      }
      if (idx % 2 === 1) {
        doc.rectFill(MARGIN_X, doc.y - 3, CONTENT_WIDTH, 13, [0.985, 0.988, 0.992]);
      }
      doc.text(truncateText(ep.method, 7), epHeaders[0].x, doc.y, { font: 'F2', size: 7.5, color: COLOR_INK });
      doc.text(truncateText(ep.url, 48), epHeaders[1].x, doc.y, { font: 'F3', size: 7, color: COLOR_MUTED });
      doc.text(String(ep.count), epHeaders[2].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.text(String(ep.success2xx), epHeaders[3].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_GREEN });
      doc.text(String(ep.rateLimited429), epHeaders[4].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_AMBER });
      doc.text(String(ep.errors), epHeaders[5].x, doc.y, { font: 'F3', size: 7.5, color: ep.errors > 0 ? COLOR_RED : COLOR_MUTED });
      doc.text(`${ep.avgMs}`, epHeaders[6].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.text(`${ep.p95Ms}`, epHeaders[7].x, doc.y, { font: 'F2', size: 7.5, color: COLOR_INK });
      doc.text(`${ep.maxMs}`, epHeaders[8].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.y -= 13;
    });
  }

  // Time-Series Throughput Summary
  const ts = summary.timeseries;
  if (ts && ts.length > 0) {
    doc.y -= 6;
    doc.sectionHeading('Throughput & Latency Timeline');
    const tsCols = [
      { label: 'TIME', x: MARGIN_X + 4 },
      { label: 'WORKERS', x: MARGIN_X + 60 },
      { label: 'TOTAL RPS', x: MARGIN_X + 122 },
      { label: '2XX RPS', x: MARGIN_X + 194 },
      { label: '429 RPS', x: MARGIN_X + 260 },
      { label: 'ERR RPS', x: MARGIN_X + 324 },
      { label: 'AVG MS', x: MARGIN_X + 388 },
      { label: 'P95 MS', x: MARGIN_X + 444 },
      { label: 'SAMPLES', x: MARGIN_X + 492 },
    ];
    const drawTsHeader = () => {
      doc.ensureSpace(26);
      doc.rectFill(MARGIN_X, doc.y - 4, CONTENT_WIDTH, 15, COLOR_SURFACE);
      doc.rectStroke(MARGIN_X, doc.y - 4, CONTENT_WIDTH, 15, COLOR_BORDER, 0.5);
      tsCols.forEach((c) => doc.text(c.label, c.x, doc.y, { font: 'F2', size: 7, color: COLOR_MUTED }));
      doc.y -= 15;
    };
    drawTsHeader();
    const maxTsRows = 30;
    const stride = ts.length > maxTsRows ? Math.ceil(ts.length / maxTsRows) : 1;
    const sampledTs = ts.filter((_, idx) => idx % stride === 0 || idx === ts.length - 1);
    sampledTs.forEach((pt, idx) => {
      if (doc.y - 13 < BOTTOM_MARGIN) {
        doc.startNewPage();
        drawTsHeader();
      }
      if (idx % 2 === 1) {
        doc.rectFill(MARGIN_X, doc.y - 3, CONTENT_WIDTH, 12, [0.985, 0.988, 0.992]);
      }
      doc.text(truncateText(pt.label, 8), tsCols[0].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.text(String(pt.activeWorkers), tsCols[1].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.text(pt.rps.toFixed(1), tsCols[2].x, doc.y, { font: 'F2', size: 7.5, color: COLOR_ACCENT });
      doc.text(pt.successRps.toFixed(1), tsCols[3].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_GREEN });
      doc.text(pt.rateLimitedRps.toFixed(1), tsCols[4].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_AMBER });
      doc.text(pt.errorRps.toFixed(1), tsCols[5].x, doc.y, { font: 'F3', size: 7.5, color: pt.errorRps > 0 ? COLOR_RED : COLOR_MUTED });
      doc.text(String(pt.avgMs), tsCols[6].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.text(String(pt.p95Ms), tsCols[7].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.text(String(pt.sampleCount), tsCols[8].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_MUTED });
      doc.y -= 12;
    });
  }

  // Recent Request Samples
  if (summary.recentSamples && summary.recentSamples.length > 0) {
    doc.y -= 6;
    doc.sectionHeading(`Recent Request Samples (Latest ${Math.min(25, summary.recentSamples.length)})`);
    const sampleCols = [
      { label: 'SEQ', x: MARGIN_X + 4 },
      { label: 'METHOD', x: MARGIN_X + 36 },
      { label: 'URL', x: MARGIN_X + 82 },
      { label: 'STATUS', x: MARGIN_X + 344 },
      { label: 'LATENCY', x: MARGIN_X + 422 },
      { label: 'SIZE', x: MARGIN_X + 480 },
    ];
    const drawSampleHeader = () => {
      doc.ensureSpace(26);
      doc.rectFill(MARGIN_X, doc.y - 4, CONTENT_WIDTH, 15, COLOR_SURFACE);
      doc.rectStroke(MARGIN_X, doc.y - 4, CONTENT_WIDTH, 15, COLOR_BORDER, 0.5);
      sampleCols.forEach((c) => doc.text(c.label, c.x, doc.y, { font: 'F2', size: 7, color: COLOR_MUTED }));
      doc.y -= 15;
    };
    drawSampleHeader();

    summary.recentSamples.slice(0, 25).forEach((s, idx) => {
      if (doc.y - 13 < BOTTOM_MARGIN) {
        doc.startNewPage();
        drawSampleHeader();
      }
      if (idx % 2 === 1) {
        doc.rectFill(MARGIN_X, doc.y - 3, CONTENT_WIDTH, 12, [0.985, 0.988, 0.992]);
      }
      const statusLabel =
        s.status === 0 || s.error
          ? truncateText(s.error || 'NET ERR', 14)
          : s.status === 429
            ? `429${s.retryAfter ? ` (${s.retryAfter}s)` : ''}`
            : String(s.status);
      const statusCol: Rgb =
        s.status === 429
          ? COLOR_AMBER
          : s.status === 0 || s.status >= 500 || Boolean(s.error)
            ? COLOR_RED
            : s.status >= 200 && s.status < 300
              ? COLOR_GREEN
              : COLOR_INK;

      doc.text(`#${s.seq}`, sampleCols[0].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_MUTED });
      doc.text(truncateText(s.method, 7), sampleCols[1].x, doc.y, { font: 'F2', size: 7.5, color: COLOR_INK });
      doc.text(truncateText(s.url, 52), sampleCols[2].x, doc.y, { font: 'F3', size: 7, color: COLOR_MUTED });
      doc.text(statusLabel, sampleCols[3].x, doc.y, { font: 'F2', size: 7.5, color: statusCol });
      doc.text(`${s.durationMs} ms`, sampleCols[4].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_INK });
      doc.text(`${s.sizeBytes} B`, sampleCols[5].x, doc.y, { font: 'F3', size: 7.5, color: COLOR_MUTED });
      doc.y -= 12;
    });
  }

  return doc.serialize(generatedAt);
}

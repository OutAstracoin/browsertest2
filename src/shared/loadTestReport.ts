import {
  buildLoadTestCsvReport,
  buildLoadTestReportFilename,
  formatReportPct,
  sanitizeCsvCell,
} from './loadTestCsvReport';
import {
  PDF_BOTTOM_MARGIN,
  PDF_COLORS,
  PDF_CONTENT_WIDTH,
  PDF_MARGIN_X,
  PDF_PAGE_WIDTH,
  SimplePdfDocument,
  truncatePdfText,
  type PdfRgb,
} from './pdfWriter';
import type { LoadTestRunSummary } from './types';

export { buildLoadTestReportFilename, sanitizeCsvCell, buildLoadTestCsvReport };

export function buildLoadTestPdfReport(
  summary: LoadTestRunSummary,
  options: { generatedAt?: string } = {},
): Uint8Array {
  const generatedAt = options.generatedAt || new Date().toISOString();
  const doc = new SimplePdfDocument();
  const total = summary.completedRequests;
  const peakRps = summary.peakRps ?? summary.requestsPerSec;
  const successPct = formatReportPct(summary.success2xx, total);

  // Header Banner
  const bannerHeight = 56;
  const bannerBottom = doc.y - bannerHeight;
  doc.rectFill(PDF_MARGIN_X, bannerBottom, PDF_CONTENT_WIDTH, bannerHeight, PDF_COLORS.dark);
  doc.text('LOAD TESTING WORKBENCH REPORT', PDF_MARGIN_X + 14, bannerBottom + 36, {
    font: 'F2',
    size: 13,
    color: PDF_COLORS.white,
  });
  doc.text(truncatePdfText(summary.suiteName, 58), PDF_MARGIN_X + 14, bannerBottom + 18, {
    font: 'F1',
    size: 9.5,
    color: [0.8, 0.86, 0.94],
  });
  const statusUpper = (summary.status || 'completed').toUpperCase();
  const statusColor: PdfRgb =
    summary.status === 'aborted' ? [0.98, 0.75, 0.25] : [0.35, 0.87, 0.56];
  doc.text(`STATUS: ${statusUpper}`, PDF_PAGE_WIDTH - PDF_MARGIN_X - 130, bannerBottom + 36, {
    font: 'F2',
    size: 8.5,
    color: statusColor,
  });
  doc.text(`Run: ${truncatePdfText(summary.id, 20)}`, PDF_PAGE_WIDTH - PDF_MARGIN_X - 130, bannerBottom + 18, {
    font: 'F3',
    size: 7.5,
    color: [0.75, 0.81, 0.9],
  });
  doc.y = bannerBottom - 12;

  // 4-Column KPI Summary Row
  const kpiGap = 8;
  const kpiW = (PDF_CONTENT_WIDTH - kpiGap * 3) / 4;
  const kpiH = 54;
  const kpiBottom = doc.y - kpiH;

  const kpis: Array<{ label: string; value: string; sub: string; color: PdfRgb }> = [
    {
      label: 'THROUGHPUT',
      value: `${summary.requestsPerSec.toFixed(1)} req/s`,
      sub: `Peak ${peakRps.toFixed(1)} req/s`,
      color: PDF_COLORS.accent,
    },
    {
      label: 'P95 LATENCY',
      value: `${summary.p95Ms} ms`,
      sub: `p50 ${summary.p50Ms} | p99 ${summary.p99Ms} ms`,
      color: PDF_COLORS.ink,
    },
    {
      label: '2XX RESPONSES',
      value: `${summary.success2xx}`,
      sub: `${successPct}% of ${total} req`,
      color: PDF_COLORS.green,
    },
    {
      label: '429 & ERRORS',
      value: `${summary.rateLimited429} / ${summary.serverError5xx + summary.networkErrors}`,
      sub: `429 limited | 5xx+net err`,
      color: summary.rateLimited429 + summary.serverError5xx + summary.networkErrors > 0 ? PDF_COLORS.amber : PDF_COLORS.muted,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = PDF_MARGIN_X + idx * (kpiW + kpiGap);
    doc.rectFill(x, kpiBottom, kpiW, kpiH, PDF_COLORS.surface);
    doc.rectStroke(x, kpiBottom, kpiW, kpiH, PDF_COLORS.border, 0.7);
    doc.text(kpi.label, x + 8, kpiBottom + 40, { font: 'F2', size: 7, color: PDF_COLORS.muted });
    doc.text(kpi.value, x + 8, kpiBottom + 23, { font: 'F2', size: 12, color: kpi.color });
    doc.text(truncatePdfText(kpi.sub, 24), x + 8, kpiBottom + 9, { font: 'F3', size: 7, color: PDF_COLORS.muted });
  });
  doc.y = kpiBottom - 12;

  // Configuration Metadata Strip
  const metaH = 34;
  const metaBottom = doc.y - metaH;
  doc.rectStroke(PDF_MARGIN_X, metaBottom, PDF_CONTENT_WIDTH, metaH, PDF_COLORS.border, 0.7);
  doc.text(
    `Concurrency: ${summary.concurrency} workers  |  Ramp-Up: ${summary.rampUpSec ?? 0}s  |  Elapsed: ${(summary.elapsedMs / 1000).toFixed(2)}s  |  Completed: ${summary.completedRequests}/${summary.plannedRequests}`,
    PDF_MARGIN_X + 10,
    metaBottom + 21,
    { font: 'F3', size: 7.5, color: PDF_COLORS.ink },
  );
  doc.text(
    `Started: ${truncatePdfText(summary.startedAt, 26)}  |  Latency: min ${summary.minMs}ms | avg ${summary.avgMs}ms | max ${summary.maxMs}ms`,
    PDF_MARGIN_X + 10,
    metaBottom + 8,
    { font: 'F3', size: 7.5, color: PDF_COLORS.muted },
  );
  doc.y = metaBottom - 10;

  // Two-column Status Breakdown + Latency Distribution
  doc.sectionHeading('HTTP Status Breakdown & Latency Distribution');
  const statusEntries = Object.entries(summary.statusCounts || {}).sort((a, b) => b[1] - a[1]);
  const buckets = summary.latencyBuckets || [];
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));
  const rowCount = Math.max(statusEntries.length, buckets.length, 1);
  doc.ensureSpace(rowCount * 15 + 16);

  const leftX = PDF_MARGIN_X;
  const rightX = PDF_MARGIN_X + PDF_CONTENT_WIDTH / 2 + 10;
  const colW = PDF_CONTENT_WIDTH / 2 - 10;
  const startY = doc.y;

  // Left: Status Codes
  if (statusEntries.length === 0) {
    doc.text('No status codes recorded.', leftX, startY, { font: 'F1', size: 8, color: PDF_COLORS.muted });
  } else {
    statusEntries.slice(0, 8).forEach(([code, count], i) => {
      const rowY = startY - i * 15;
      const pct = total > 0 ? count / total : 0;
      const barColor: PdfRgb =
        code === '429'
          ? PDF_COLORS.amber
          : code === 'ERR' || code.startsWith('5')
            ? PDF_COLORS.red
            : code.startsWith('2')
              ? PDF_COLORS.green
              : PDF_COLORS.accent;
      doc.text(truncatePdfText(code, 8), leftX, rowY, { font: 'F2', size: 8, color: barColor });
      const barX = leftX + 46;
      const barMaxW = colW - 110;
      doc.rectFill(barX, rowY - 1, barMaxW, 7, PDF_COLORS.surface);
      if (count > 0) {
        doc.rectFill(barX, rowY - 1, Math.max(3, barMaxW * pct), 7, barColor);
      }
      doc.text(`${count} (${formatReportPct(count, total)}%)`, barX + barMaxW + 6, rowY, {
        font: 'F3',
        size: 7.5,
        color: PDF_COLORS.ink,
      });
    });
  }

  // Right: Latency Histogram
  if (buckets.length === 0) {
    doc.text('No latency samples recorded.', rightX, startY, { font: 'F1', size: 8, color: PDF_COLORS.muted });
  } else {
    buckets.forEach((b, i) => {
      const rowY = startY - i * 15;
      const ratio = b.count / maxBucket;
      doc.text(truncatePdfText(b.label, 11), rightX, rowY, { font: 'F3', size: 7.5, color: PDF_COLORS.muted });
      const barX = rightX + 60;
      const barMaxW = colW - 104;
      doc.rectFill(barX, rowY - 1, barMaxW, 7, PDF_COLORS.surface);
      if (b.count > 0) {
        doc.rectFill(barX, rowY - 1, Math.max(3, barMaxW * ratio), 7, PDF_COLORS.accent);
      }
      doc.text(String(b.count), barX + barMaxW + 6, rowY, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
    });
  }

  doc.y = startY - Math.max(Math.min(statusEntries.length, 8), buckets.length, 1) * 15 - 10;

  // Per-Endpoint Performance Table
  doc.sectionHeading('Per-Endpoint Performance');
  const epHeaders = [
    { label: 'METHOD', x: PDF_MARGIN_X + 4 },
    { label: 'ENDPOINT URL', x: PDF_MARGIN_X + 48 },
    { label: 'REQ', x: PDF_MARGIN_X + 296 },
    { label: '2XX', x: PDF_MARGIN_X + 332 },
    { label: '429', x: PDF_MARGIN_X + 368 },
    { label: 'ERR', x: PDF_MARGIN_X + 404 },
    { label: 'AVG', x: PDF_MARGIN_X + 436 },
    { label: 'P95', x: PDF_MARGIN_X + 472 },
    { label: 'MAX', x: PDF_MARGIN_X + 506 },
  ];

  const drawEndpointHeader = () => {
    doc.ensureSpace(28);
    doc.rectFill(PDF_MARGIN_X, doc.y - 4, PDF_CONTENT_WIDTH, 15, PDF_COLORS.surface);
    doc.rectStroke(PDF_MARGIN_X, doc.y - 4, PDF_CONTENT_WIDTH, 15, PDF_COLORS.border, 0.5);
    epHeaders.forEach((h) => doc.text(h.label, h.x, doc.y, { font: 'F2', size: 7, color: PDF_COLORS.muted }));
    doc.y -= 16;
  };

  drawEndpointHeader();
  if (!summary.endpointStats || summary.endpointStats.length === 0) {
    doc.text('No endpoint statistics recorded.', PDF_MARGIN_X + 4, doc.y, { font: 'F1', size: 8, color: PDF_COLORS.muted });
    doc.y -= 14;
  } else {
    summary.endpointStats.forEach((ep, idx) => {
      if (doc.y - 14 < PDF_BOTTOM_MARGIN) {
        doc.startNewPage();
        drawEndpointHeader();
      }
      if (idx % 2 === 1) {
        doc.rectFill(PDF_MARGIN_X, doc.y - 3, PDF_CONTENT_WIDTH, 13, PDF_COLORS.zebraRow);
      }
      doc.text(truncatePdfText(ep.method, 7), epHeaders[0].x, doc.y, { font: 'F2', size: 7.5, color: PDF_COLORS.ink });
      doc.text(truncatePdfText(ep.url, 48), epHeaders[1].x, doc.y, { font: 'F3', size: 7, color: PDF_COLORS.muted });
      doc.text(String(ep.count), epHeaders[2].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.text(String(ep.success2xx), epHeaders[3].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.green });
      doc.text(String(ep.rateLimited429), epHeaders[4].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.amber });
      doc.text(String(ep.errors), epHeaders[5].x, doc.y, { font: 'F3', size: 7.5, color: ep.errors > 0 ? PDF_COLORS.red : PDF_COLORS.muted });
      doc.text(`${ep.avgMs}`, epHeaders[6].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.text(`${ep.p95Ms}`, epHeaders[7].x, doc.y, { font: 'F2', size: 7.5, color: PDF_COLORS.ink });
      doc.text(`${ep.maxMs}`, epHeaders[8].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.y -= 13;
    });
  }

  // Time-Series Throughput Summary
  const ts = summary.timeseries;
  if (ts && ts.length > 0) {
    doc.y -= 6;
    doc.sectionHeading('Throughput & Latency Timeline');
    const tsCols = [
      { label: 'TIME', x: PDF_MARGIN_X + 4 },
      { label: 'WORKERS', x: PDF_MARGIN_X + 60 },
      { label: 'TOTAL RPS', x: PDF_MARGIN_X + 122 },
      { label: '2XX RPS', x: PDF_MARGIN_X + 194 },
      { label: '429 RPS', x: PDF_MARGIN_X + 260 },
      { label: 'ERR RPS', x: PDF_MARGIN_X + 324 },
      { label: 'AVG MS', x: PDF_MARGIN_X + 388 },
      { label: 'P95 MS', x: PDF_MARGIN_X + 444 },
      { label: 'SAMPLES', x: PDF_MARGIN_X + 492 },
    ];
    const drawTsHeader = () => {
      doc.ensureSpace(26);
      doc.rectFill(PDF_MARGIN_X, doc.y - 4, PDF_CONTENT_WIDTH, 15, PDF_COLORS.surface);
      doc.rectStroke(PDF_MARGIN_X, doc.y - 4, PDF_CONTENT_WIDTH, 15, PDF_COLORS.border, 0.5);
      tsCols.forEach((c) => doc.text(c.label, c.x, doc.y, { font: 'F2', size: 7, color: PDF_COLORS.muted }));
      doc.y -= 15;
    };
    drawTsHeader();
    const maxTsRows = 30;
    const stride = ts.length > maxTsRows ? Math.ceil(ts.length / maxTsRows) : 1;
    const sampledTs = ts.filter((_, idx) => idx % stride === 0 || idx === ts.length - 1);
    sampledTs.forEach((pt, idx) => {
      if (doc.y - 13 < PDF_BOTTOM_MARGIN) {
        doc.startNewPage();
        drawTsHeader();
      }
      if (idx % 2 === 1) {
        doc.rectFill(PDF_MARGIN_X, doc.y - 3, PDF_CONTENT_WIDTH, 12, PDF_COLORS.zebraRow);
      }
      doc.text(truncatePdfText(pt.label, 8), tsCols[0].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.text(String(pt.activeWorkers), tsCols[1].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.text(pt.rps.toFixed(1), tsCols[2].x, doc.y, { font: 'F2', size: 7.5, color: PDF_COLORS.accent });
      doc.text(pt.successRps.toFixed(1), tsCols[3].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.green });
      doc.text(pt.rateLimitedRps.toFixed(1), tsCols[4].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.amber });
      doc.text(pt.errorRps.toFixed(1), tsCols[5].x, doc.y, { font: 'F3', size: 7.5, color: pt.errorRps > 0 ? PDF_COLORS.red : PDF_COLORS.muted });
      doc.text(String(pt.avgMs), tsCols[6].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.text(String(pt.p95Ms), tsCols[7].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.text(String(pt.sampleCount), tsCols[8].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.muted });
      doc.y -= 12;
    });
  }

  // Recent Request Samples
  if (summary.recentSamples && summary.recentSamples.length > 0) {
    doc.y -= 6;
    doc.sectionHeading(`Recent Request Samples (Latest ${Math.min(25, summary.recentSamples.length)})`);
    const sampleCols = [
      { label: 'SEQ', x: PDF_MARGIN_X + 4 },
      { label: 'METHOD', x: PDF_MARGIN_X + 36 },
      { label: 'URL', x: PDF_MARGIN_X + 82 },
      { label: 'STATUS', x: PDF_MARGIN_X + 344 },
      { label: 'LATENCY', x: PDF_MARGIN_X + 422 },
      { label: 'SIZE', x: PDF_MARGIN_X + 480 },
    ];
    const drawSampleHeader = () => {
      doc.ensureSpace(26);
      doc.rectFill(PDF_MARGIN_X, doc.y - 4, PDF_CONTENT_WIDTH, 15, PDF_COLORS.surface);
      doc.rectStroke(PDF_MARGIN_X, doc.y - 4, PDF_CONTENT_WIDTH, 15, PDF_COLORS.border, 0.5);
      sampleCols.forEach((c) => doc.text(c.label, c.x, doc.y, { font: 'F2', size: 7, color: PDF_COLORS.muted }));
      doc.y -= 15;
    };
    drawSampleHeader();

    summary.recentSamples.slice(0, 25).forEach((s, idx) => {
      if (doc.y - 13 < PDF_BOTTOM_MARGIN) {
        doc.startNewPage();
        drawSampleHeader();
      }
      if (idx % 2 === 1) {
        doc.rectFill(PDF_MARGIN_X, doc.y - 3, PDF_CONTENT_WIDTH, 12, PDF_COLORS.zebraRow);
      }
      const statusLabel =
        s.status === 0 || s.error
          ? truncatePdfText(s.error || 'NET ERR', 14)
          : s.status === 429
            ? `429${s.retryAfter ? ` (${s.retryAfter}s)` : ''}`
            : String(s.status);
      const statusCol: PdfRgb =
        s.status === 429
          ? PDF_COLORS.amber
          : s.status === 0 || s.status >= 500 || Boolean(s.error)
            ? PDF_COLORS.red
            : s.status >= 200 && s.status < 300
              ? PDF_COLORS.green
              : PDF_COLORS.ink;

      doc.text(`#${s.seq}`, sampleCols[0].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.muted });
      doc.text(truncatePdfText(s.method, 7), sampleCols[1].x, doc.y, { font: 'F2', size: 7.5, color: PDF_COLORS.ink });
      doc.text(truncatePdfText(s.url, 52), sampleCols[2].x, doc.y, { font: 'F3', size: 7, color: PDF_COLORS.muted });
      doc.text(statusLabel, sampleCols[3].x, doc.y, { font: 'F2', size: 7.5, color: statusCol });
      doc.text(`${s.durationMs} ms`, sampleCols[4].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.ink });
      doc.text(`${s.sizeBytes} B`, sampleCols[5].x, doc.y, { font: 'F3', size: 7.5, color: PDF_COLORS.muted });
      doc.y -= 12;
    });
  }

  return doc.serialize(`PrismQA Load Testing Workbench Report | Generated ${truncatePdfText(generatedAt, 28)}`);
}

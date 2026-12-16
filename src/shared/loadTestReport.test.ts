import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLoadTestCsvReport,
  buildLoadTestPdfReport,
  buildLoadTestReportFilename,
  sanitizeCsvCell,
} from './loadTestReport';
import { summarizeLoadTestSamples } from './loadTest';
import type { LoadTestSample } from './types';

function createFixtureSummary(sampleCount = 12, suiteName = 'Checkout Burst (Prod)') {
  const startedAtMs = Date.parse('2026-04-01T12:00:00.000Z');
  const samples: LoadTestSample[] = Array.from({ length: sampleCount }, (_, idx) => ({
    seq: idx + 1,
    targetId: idx % 2 === 0 ? 'tgt-1' : 'tgt-2',
    method: idx % 2 === 0 ? 'GET' : 'POST',
    url:
      idx % 2 === 0
        ? 'http://127.0.0.1:3000/api/sandbox/rate-limited'
        : 'http://127.0.0.1:3000/api/sandbox/checkout?step=confirm',
    status: idx % 5 === 4 ? 429 : 200,
    durationMs: 12 + idx * 7,
    sizeBytes: 256 + idx * 14,
    timestamp: new Date(startedAtMs + idx * 180).toISOString(),
    elapsedMs: idx * 180,
    rateLimited: idx % 5 === 4,
    retryAfter: idx % 5 === 4 ? '2' : undefined,
  }));

  return summarizeLoadTestSamples({
    id: 'lt-run-fixture-01',
    suiteName,
    status: 'completed',
    startedAt: new Date(startedAtMs).toISOString(),
    startedAtMs,
    endedAt: new Date(startedAtMs + 2500).toISOString(),
    elapsedMs: 2500,
    concurrency: 6,
    rampUpSec: 2,
    plannedRequests: sampleCount,
    samples,
  });
}

describe('Load testing report exporters (CSV & PDF)', () => {
  it('generates safe filenames for CSV and PDF reports', () => {
    const csvName = buildLoadTestReportFilename('API Burst / Test #1!', 'csv', '2026-04-01T12:34:56.789Z');
    const pdfName = buildLoadTestReportFilename('API Burst / Test #1!', 'pdf', '2026-04-01T12:34:56.789Z');
    assert.equal(csvName, 'prismqa-loadtest-api-burst-test-1-20260401-123456.csv');
    assert.equal(pdfName, 'prismqa-loadtest-api-burst-test-1-20260401-123456.pdf');
  });

  it('neutralizes CSV spreadsheet formula injection and quotes special characters', () => {
    assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
    assert.equal(sanitizeCsvCell('+1+1'), `'+1+1`);
    assert.equal(sanitizeCsvCell('-alert'), `'-alert`);
    assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), `'@SUM(A1:A2)`);
    assert.equal(sanitizeCsvCell('plain, with comma'), '"plain, with comma"');
    assert.equal(sanitizeCsvCell(42.5), '42.5');
  });

  it('exports a complete multi-section CSV summary report', () => {
    const summary = createFixtureSummary(10, '=Malicious, Suite');
    const csv = buildLoadTestCsvReport(summary);

    assert.ok(csv.includes('Section,Field,Value'));
    assert.ok(csv.includes('Summary,Suite Name,"\'=Malicious, Suite"'));
    assert.ok(csv.includes('HTTP Status Breakdown'));
    assert.ok(csv.includes('Latency Distribution'));
    assert.ok(csv.includes('Per-Endpoint Performance'));
    assert.ok(csv.includes('Throughput Time-Series'));
    assert.ok(csv.includes('Recent Request Samples'));
    assert.ok(csv.includes('http://127.0.0.1:3000/api/sandbox/rate-limited'));
    assert.ok(csv.includes('429,2,20'));
  });

  it('generates a spec-compliant PDF 1.4 binary with xref table, escaped text, and multi-page flow', () => {
    const summary = createFixtureSummary(35, 'Checkout (Special \\ Chars) – Test');
    const pdfBytes = buildLoadTestPdfReport(summary, { generatedAt: '2026-04-01T12:05:00.000Z' });
    const pdfText = new TextDecoder().decode(pdfBytes);

    assert.ok(pdfBytes instanceof Uint8Array);
    assert.ok(pdfBytes.length > 1500);
    assert.ok(pdfText.startsWith('%PDF-1.4\n'));
    assert.ok(pdfText.includes('/Type /Catalog /Pages 2 0 R'));
    assert.ok(pdfText.includes('/BaseFont /Helvetica'));
    assert.ok(pdfText.includes('/BaseFont /Helvetica-Bold'));
    assert.ok(pdfText.includes('/BaseFont /Courier'));
    assert.ok(pdfText.includes('LOAD TESTING WORKBENCH REPORT'));
    // Escaped parentheses and backslash in suite name
    assert.ok(pdfText.includes('Checkout \\(Special \\\\ Chars\\) - Test'));
    // Multi-page pagination triggered by 25+ recent samples + timeline
    assert.ok(pdfText.includes('/Count 2') || pdfText.includes('/Count 3'));
    assert.ok(pdfText.includes('xref\n'));
    assert.ok(pdfText.includes('trailer\n'));
    assert.ok(pdfText.trimEnd().endsWith('%%EOF'));

    // Verify startxref points directly to "xref" byte offset
    const startXrefMatch = pdfText.match(/startxref\n(\d+)\n%%EOF/);
    assert.ok(startXrefMatch, 'startxref offset must exist');
    const offset = Number(startXrefMatch[1]);
    const sliceAtOffset = new TextDecoder().decode(pdfBytes.slice(offset, offset + 4));
    assert.equal(sliceAtOffset, 'xref');
  });
});

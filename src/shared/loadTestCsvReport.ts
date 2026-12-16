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

export function formatReportPct(part: number, total: number): string {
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
    ['Success Rate (%)', Number(formatReportPct(summary.success2xx, total))],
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
    lines.push(csvRow([code, count, Number(formatReportPct(count, total))]));
  }

  lines.push('');
  lines.push(csvRow(['Latency Distribution']));
  lines.push(csvRow(['Bucket', 'Count', 'Share (%)']));
  for (const bucket of summary.latencyBuckets || []) {
    lines.push(csvRow([bucket.label, bucket.count, Number(formatReportPct(bucket.count, total))]));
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

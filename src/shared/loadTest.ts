import type {
  LoadTestConfig,
  LoadTestEndpointStats,
  LoadTestLatencyBucket,
  LoadTestRequestTarget,
  LoadTestRunSummary,
  LoadTestSample,
  NetworkLogEntry,
} from './types';

const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'content-length',
]);

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function validateLoadTestTargetUrl(
  rawUrl: string,
  localOrigin = 'http://127.0.0.1:3000',
): { valid: boolean; normalizedUrl?: string; error?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Target URL cannot be empty.' };
  }

  const candidate = trimmed.startsWith('/') ? `${localOrigin.replace(/\/$/, '')}${trimmed}` : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'Malformed target URL.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only http:// and https:// URLs are supported for HTTP replay.' };
  }

  const hostLower = parsed.hostname.toLowerCase();
  const localParsed = new URL(localOrigin);
  const isLocalSandboxOrigin =
    (hostLower === '127.0.0.1' || hostLower === 'localhost') &&
    (parsed.port || (parsed.protocol === 'https:' ? '443' : '80')) ===
      (localParsed.port || (localParsed.protocol === 'https:' ? '443' : '80'));

  if (isLocalSandboxOrigin) {
    // Allow local replay strictly against sandbox endpoints to avoid hitting internal workbench APIs
    if (parsed.pathname.startsWith('/api/sandbox/') || parsed.pathname.startsWith('/sandbox/')) {
      return { valid: true, normalizedUrl: parsed.toString() };
    }
    return {
      valid: false,
      error: 'Local replay targets must point to /api/sandbox/* or /sandbox/* endpoints.',
    };
  }

  if (
    hostLower === 'localhost' ||
    hostLower === 'metadata.google.internal' ||
    hostLower.endsWith('.internal') ||
    hostLower.endsWith('.local') ||
    hostLower === '::1' ||
    hostLower === '[::1]' ||
    hostLower.startsWith('[fe80:') ||
    hostLower.startsWith('[fc') ||
    hostLower.startsWith('[fd') ||
    isPrivateOrBlockedIpv4(hostLower)
  ) {
    return { valid: false, error: 'Private, loopback, and metadata addresses are blocked for replay.' };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

export function clampLoadTestConfig(config: LoadTestConfig): LoadTestConfig {
  const concurrency = Math.max(1, Math.min(50, Math.floor(Number(config.concurrency) || 1)));
  const totalRequests = Math.max(1, Math.min(1000, Math.floor(Number(config.totalRequests) || 1)));
  const timeoutMs = Math.max(500, Math.min(30000, Math.floor(Number(config.timeoutMs) || 5000)));
  const delayBetweenRequestsMs = Math.max(
    0,
    Math.min(5000, Math.floor(Number(config.delayBetweenRequestsMs) || 0)),
  );
  return {
    ...config,
    suiteName: (config.suiteName || 'Recorded Traffic Load Test').trim(),
    concurrency,
    totalRequests,
    timeoutMs,
    delayBetweenRequestsMs,
  };
}

export function sanitizeReplayHeaders(rawHeaders: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHeaders || {})) {
    const lower = k.toLowerCase().trim();
    if (!lower || HOP_BY_HOP_HEADERS.has(lower)) continue;
    out[k] = String(v);
  }
  return out;
}

export function networkLogsToReplayTargets(
  logs: NetworkLogEntry[],
  maxItems = 25,
  localOrigin = 'http://127.0.0.1:3000',
): LoadTestRequestTarget[] {
  const targets: LoadTestRequestTarget[] = [];
  const seen = new Set<string>();

  for (const entry of logs) {
    if (entry.method === 'CONNECT' || entry.blocked) continue;
    const check = validateLoadTestTargetUrl(entry.url, localOrigin);
    if (!check.valid || !check.normalizedUrl) continue;

    const dedupeKey = `${entry.method.toUpperCase()} ${check.normalizedUrl} ${entry.requestBody || ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    let name = entry.path || check.normalizedUrl;
    try {
      const u = new URL(check.normalizedUrl);
      name = `${entry.method.toUpperCase()} ${u.pathname}${u.search}`;
    } catch {
      // Keep fallback
    }

    targets.push({
      id: `rec-tgt-${targets.length + 1}-${Date.now()}`,
      name,
      method: entry.method.toUpperCase(),
      url: check.normalizedUrl,
      headers: sanitizeReplayHeaders(entry.requestHeaders),
      body: entry.requestBody,
      enabled: true,
    });

    if (targets.length >= maxItems) break;
  }

  return targets;
}

export function computePercentile(sortedAscending: number[], percentile: number): number {
  if (sortedAscending.length === 0) return 0;
  if (sortedAscending.length === 1) return Math.round(sortedAscending[0]);
  const rank = Math.ceil((percentile / 100) * sortedAscending.length) - 1;
  const idx = Math.max(0, Math.min(sortedAscending.length - 1, rank));
  return Math.round(sortedAscending[idx]);
}

export function buildLatencyBuckets(durations: number[]): LoadTestLatencyBucket[] {
  const ranges: Array<{ label: string; min: number; max: number }> = [
    { label: '0–10ms', min: 0, max: 10 },
    { label: '10–25ms', min: 10, max: 25 },
    { label: '25–50ms', min: 25, max: 50 },
    { label: '50–100ms', min: 50, max: 100 },
    { label: '100–250ms', min: 100, max: 250 },
    { label: '250ms+', min: 250, max: Number.POSITIVE_INFINITY },
  ];
  return ranges.map((r) => ({
    label: r.label,
    count: durations.filter((d) => d >= r.min && d < r.max).length,
  }));
}

export function summarizeLoadTestSamples(params: {
  id: string;
  suiteName: string;
  status: 'running' | 'completed' | 'aborted';
  startedAt: string;
  endedAt?: string;
  elapsedMs: number;
  concurrency: number;
  plannedRequests: number;
  samples: LoadTestSample[];
}): LoadTestRunSummary {
  const { id, suiteName, status, startedAt, endedAt, elapsedMs, concurrency, plannedRequests, samples } = params;
  let success2xx = 0;
  let redirect3xx = 0;
  let clientError4xx = 0;
  let rateLimited429 = 0;
  let serverError5xx = 0;
  let networkErrors = 0;
  const statusCounts: Record<string, number> = {};
  const durations: number[] = [];

  const byTarget = new Map<
    string,
    {
      targetId: string;
      method: string;
      url: string;
      durations: number[];
      success2xx: number;
      rateLimited429: number;
      errors: number;
    }
  >();

  for (const s of samples) {
    durations.push(s.durationMs);
    const codeKey = s.error && s.status === 0 ? 'ERR' : String(s.status);
    statusCounts[codeKey] = (statusCounts[codeKey] || 0) + 1;

    if (s.status === 0 || s.error) {
      networkErrors++;
    } else if (s.status === 429) {
      rateLimited429++;
      clientError4xx++;
    } else if (s.status >= 200 && s.status < 300) {
      success2xx++;
    } else if (s.status >= 300 && s.status < 400) {
      redirect3xx++;
    } else if (s.status >= 400 && s.status < 500) {
      clientError4xx++;
    } else if (s.status >= 500) {
      serverError5xx++;
    }

    const tKey = `${s.method} ${s.url}`;
    const existing = byTarget.get(tKey) || {
      targetId: s.targetId,
      method: s.method,
      url: s.url,
      durations: [],
      success2xx: 0,
      rateLimited429: 0,
      errors: 0,
    };
    existing.durations.push(s.durationMs);
    if (s.status >= 200 && s.status < 300) existing.success2xx++;
    else if (s.status === 429) existing.rateLimited429++;
    else if (s.status === 0 || s.status >= 400 || s.error) existing.errors++;
    byTarget.set(tKey, existing);
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const safeElapsedSec = Math.max(0.05, elapsedMs / 1000);

  const endpointStats: LoadTestEndpointStats[] = Array.from(byTarget.values()).map((grp) => {
    const grpSorted = [...grp.durations].sort((a, b) => a - b);
    const grpSum = grpSorted.reduce((a, b) => a + b, 0);
    return {
      targetId: grp.targetId,
      method: grp.method,
      url: grp.url,
      count: grpSorted.length,
      success2xx: grp.success2xx,
      rateLimited429: grp.rateLimited429,
      errors: grp.errors,
      avgMs: grpSorted.length ? Math.round(grpSum / grpSorted.length) : 0,
      p95Ms: computePercentile(grpSorted, 95),
      maxMs: grpSorted.length ? Math.round(grpSorted[grpSorted.length - 1]) : 0,
    };
  });

  return {
    id,
    suiteName,
    status,
    startedAt,
    endedAt,
    elapsedMs: Math.max(1, Math.round(elapsedMs)),
    concurrency,
    plannedRequests,
    completedRequests: samples.length,
    success2xx,
    redirect3xx,
    clientError4xx,
    rateLimited429,
    serverError5xx,
    networkErrors,
    minMs: sorted.length ? Math.round(sorted[0]) : 0,
    avgMs: sorted.length ? Math.round(sum / sorted.length) : 0,
    p50Ms: computePercentile(sorted, 50),
    p95Ms: computePercentile(sorted, 95),
    p99Ms: computePercentile(sorted, 99),
    maxMs: sorted.length ? Math.round(sorted[sorted.length - 1]) : 0,
    requestsPerSec: Number((samples.length / safeElapsedSec).toFixed(1)),
    statusCounts,
    endpointStats,
    latencyBuckets: buildLatencyBuckets(durations),
    recentSamples: samples.slice(-60).reverse(),
  };
}

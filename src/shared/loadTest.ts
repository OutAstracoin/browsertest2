import type {
  LoadTestConfig,
  LoadTestEndpointStats,
  LoadTestLatencyBucket,
  LoadTestPhase,
  LoadTestRequestTarget,
  LoadTestRunSummary,
  LoadTestSample,
  LoadTestTimeseriesPoint,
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
  const rawRamp = Number(config.rampUpSec);
  const rampUpSec = Number.isFinite(rawRamp) ? Math.max(0, Math.min(120, Math.round(rawRamp))) : 0;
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
    rampUpSec,
    timeoutMs,
    delayBetweenRequestsMs,
  };
}

/**
 * Computes the linear staggered launch delay (ms) for a virtual worker during ramp-up.
 * Worker 0 always launches immediately at 0ms; the final worker launches at rampUpSec * 1000ms.
 */
export function computeWorkerStartDelayMs(
  workerIndex: number,
  workerCount: number,
  rampUpSec: number,
): number {
  const safeCount = Math.max(1, Math.floor(workerCount));
  const safeIndex = Math.max(0, Math.min(safeCount - 1, Math.floor(workerIndex)));
  const safeRampMs = Math.max(0, Math.min(120, Number(rampUpSec) || 0)) * 1000;
  if (safeRampMs <= 0 || safeCount <= 1 || safeIndex === 0) return 0;
  return Math.round((safeIndex / (safeCount - 1)) * safeRampMs);
}

/**
 * Computes how many virtual workers have been launched at elapsedMs under linear ramp-up,
 * along with ramp-up progress percentage and current execution phase.
 */
export function computeRampUpState(params: {
  elapsedMs: number;
  workerCount: number;
  rampUpSec: number;
  status: 'running' | 'completed' | 'aborted';
}): {
  scheduledWorkers: number;
  rampUpElapsedMs: number;
  rampUpProgressPct: number;
  phase: LoadTestPhase;
} {
  const safeWorkers = Math.max(1, Math.floor(params.workerCount));
  const safeElapsedMs = Math.max(0, Math.round(params.elapsedMs));
  const safeRampMs = Math.max(0, Math.min(120, Number(params.rampUpSec) || 0)) * 1000;

  let scheduledWorkers = safeWorkers;
  if (safeRampMs > 0 && safeWorkers > 1) {
    let count = 0;
    for (let i = 0; i < safeWorkers; i++) {
      if (computeWorkerStartDelayMs(i, safeWorkers, params.rampUpSec) <= safeElapsedMs) {
        count++;
      }
    }
    scheduledWorkers = Math.max(1, count);
  }

  const rampUpElapsedMs = safeRampMs > 0 ? Math.min(safeRampMs, safeElapsedMs) : 0;
  const rampUpProgressPct =
    safeRampMs <= 0 ? 100 : Math.min(100, Math.round((rampUpElapsedMs / safeRampMs) * 100));

  let phase: LoadTestPhase;
  if (params.status === 'aborted') {
    phase = 'aborted';
  } else if (params.status === 'completed') {
    phase = 'completed';
  } else if (safeRampMs > 0 && safeElapsedMs < safeRampMs) {
    phase = 'ramping';
  } else {
    phase = 'steady';
  }

  return {
    scheduledWorkers,
    rampUpElapsedMs,
    rampUpProgressPct,
    phase,
  };
}

/**
 * Generates a deterministic pre-run schedule curve previewing how virtual workers
 * scale from t=0 through the configured ramp-up window and steady-state hold.
 */
export function buildPlannedRampCurve(
  concurrency: number,
  rampUpSec: number,
): Array<{ offsetSec: number; label: string; plannedWorkers: number }> {
  const safeConcurrency = Math.max(1, Math.min(50, Math.floor(Number(concurrency) || 1)));
  const safeRampSec = Math.max(0, Math.min(120, Math.round(Number(rampUpSec) || 0)));

  if (safeRampSec === 0) {
    return [
      { offsetSec: 0, label: '0s', plannedWorkers: safeConcurrency },
      { offsetSec: 1, label: '1s', plannedWorkers: safeConcurrency },
      { offsetSec: 2, label: '2s', plannedWorkers: safeConcurrency },
      { offsetSec: 3, label: '3s', plannedWorkers: safeConcurrency },
    ];
  }

  const holdSec = Math.max(2, Math.min(10, Math.ceil(safeRampSec * 0.35)));
  const totalSec = safeRampSec + holdSec;
  const maxSteps = 24;
  const stepSec = totalSec <= maxSteps ? 1 : Math.ceil(totalSec / maxSteps);
  const points: Array<{ offsetSec: number; label: string; plannedWorkers: number }> = [];

  for (let sec = 0; sec <= totalSec; sec += stepSec) {
    const state = computeRampUpState({
      elapsedMs: sec * 1000,
      workerCount: safeConcurrency,
      rampUpSec: safeRampSec,
      status: 'running',
    });
    points.push({
      offsetSec: sec,
      label: `${sec}s`,
      plannedWorkers: state.scheduledWorkers,
    });
  }

  if (points[points.length - 1]?.offsetSec !== totalSec) {
    points.push({
      offsetSec: totalSec,
      label: `${totalSec}s`,
      plannedWorkers: safeConcurrency,
    });
  }

  return points;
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

/**
 * Aggregates load-test request samples into bounded, fixed-width time-series buckets
 * for real-time throughput (RPS), error/429 rate, latency, and active-worker charts.
 */
export function buildLoadTestTimeseries(params: {
  samples: LoadTestSample[];
  startedAtMs: number;
  elapsedMs: number;
  workerCount: number;
  rampUpSec: number;
  bucketMs?: number;
}): LoadTestTimeseriesPoint[] {
  const safeElapsedMs = Math.max(100, Math.round(params.elapsedMs));
  const safeWorkerCount = Math.max(1, Math.floor(params.workerCount));
  const safeRampUpSec = Math.max(0, Math.min(120, Number(params.rampUpSec) || 0));

  // Auto-select bucket width so timeseries stays bounded (<= 100 buckets) and crisp
  const bucketMs =
    params.bucketMs && params.bucketMs >= 100
      ? Math.round(params.bucketMs)
      : safeElapsedMs <= 20000
        ? 500
        : safeElapsedMs <= 60000
          ? 1000
          : 2000;

  const bucketCount = Math.max(1, Math.min(120, Math.ceil(safeElapsedMs / bucketMs)));
  const buckets: Array<{
    durations: number[];
    total: number;
    success2xx: number;
    rateLimited429: number;
    errors: number;
  }> = Array.from({ length: bucketCount }, () => ({
    durations: [],
    total: 0,
    success2xx: 0,
    rateLimited429: 0,
    errors: 0,
  }));

  for (const s of params.samples) {
    let offsetMs: number;
    if (typeof s.elapsedMs === 'number' && Number.isFinite(s.elapsedMs)) {
      offsetMs = Math.max(0, s.elapsedMs);
    } else {
      const parsedTs = Date.parse(s.timestamp);
      offsetMs = Number.isFinite(parsedTs) && Number.isFinite(params.startedAtMs)
        ? Math.max(0, parsedTs - params.startedAtMs)
        : 0;
    }
    const idx = Math.max(0, Math.min(bucketCount - 1, Math.floor(offsetMs / bucketMs)));
    const bucket = buckets[idx];
    bucket.total++;
    bucket.durations.push(s.durationMs);
    if (s.status >= 200 && s.status < 300) {
      bucket.success2xx++;
    } else if (s.status === 429 || s.rateLimited) {
      bucket.rateLimited429++;
    } else if (s.status === 0 || s.status >= 400 || Boolean(s.error)) {
      bucket.errors++;
    }
  }

  return buckets.map((bucket, idx) => {
    const bucketStartMs = idx * bucketMs;
    const bucketEndMs = Math.min(safeElapsedMs, (idx + 1) * bucketMs);
    // Avoid extreme RPS spikes on tiny partial final buckets (< 150ms)
    const effectiveWindowSec = Math.max(0.25, (bucketEndMs - bucketStartMs) / 1000);
    const offsetSec = Number((bucketEndMs / 1000).toFixed(1));
    const sorted = [...bucket.durations].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const rampState = computeRampUpState({
      elapsedMs: bucketEndMs,
      workerCount: safeWorkerCount,
      rampUpSec: safeRampUpSec,
      status: 'running',
    });

    return {
      offsetSec,
      label: `${offsetSec.toFixed(offsetSec % 1 === 0 ? 0 : 1)}s`,
      rps: Number((bucket.total / effectiveWindowSec).toFixed(1)),
      successRps: Number((bucket.success2xx / effectiveWindowSec).toFixed(1)),
      rateLimitedRps: Number((bucket.rateLimited429 / effectiveWindowSec).toFixed(1)),
      errorRps: Number((bucket.errors / effectiveWindowSec).toFixed(1)),
      avgMs: sorted.length > 0 ? Math.round(sum / sorted.length) : 0,
      p95Ms: computePercentile(sorted, 95),
      activeWorkers: rampState.scheduledWorkers,
      sampleCount: bucket.total,
    };
  });
}

export function summarizeLoadTestSamples(params: {
  id: string;
  suiteName: string;
  status: 'running' | 'completed' | 'aborted';
  startedAt: string;
  startedAtMs?: number;
  endedAt?: string;
  elapsedMs: number;
  concurrency: number;
  rampUpSec?: number;
  activeWorkers?: number;
  plannedRequests: number;
  samples: LoadTestSample[];
}): LoadTestRunSummary {
  const { id, suiteName, status, startedAt, endedAt, elapsedMs, concurrency, plannedRequests, samples } = params;
  const rampUpSec = Math.max(0, Math.min(120, Math.round(Number(params.rampUpSec) || 0)));
  const effectiveWorkers = Math.max(1, Math.min(concurrency, plannedRequests));
  const startedAtMs =
    typeof params.startedAtMs === 'number' && Number.isFinite(params.startedAtMs)
      ? params.startedAtMs
      : Date.parse(startedAt) || 0;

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

  const rampState = computeRampUpState({
    elapsedMs,
    workerCount: effectiveWorkers,
    rampUpSec,
    status,
  });

  const timeseries = buildLoadTestTimeseries({
    samples,
    startedAtMs,
    elapsedMs,
    workerCount: effectiveWorkers,
    rampUpSec,
  });

  const avgRps = Number((samples.length / safeElapsedSec).toFixed(1));
  const peakRps = timeseries.reduce((max, pt) => Math.max(max, pt.rps), avgRps);
  const liveActiveWorkers =
    typeof params.activeWorkers === 'number' && Number.isFinite(params.activeWorkers)
      ? Math.max(0, Math.min(effectiveWorkers, Math.round(params.activeWorkers)))
      : status === 'running'
        ? rampState.scheduledWorkers
        : 0;

  return {
    id,
    suiteName,
    status,
    phase: rampState.phase,
    startedAt,
    endedAt,
    elapsedMs: Math.max(1, Math.round(elapsedMs)),
    concurrency,
    rampUpSec,
    activeWorkers: liveActiveWorkers,
    rampUpElapsedMs: rampState.rampUpElapsedMs,
    rampUpProgressPct: rampState.rampUpProgressPct,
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
    requestsPerSec: avgRps,
    peakRps: Number(peakRps.toFixed(1)),
    statusCounts,
    endpointStats,
    latencyBuckets: buildLatencyBuckets(durations),
    timeseries,
    recentSamples: samples.slice(-60).reverse(),
  };
}

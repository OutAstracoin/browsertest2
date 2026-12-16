import type {
  LoadTestEndpointStats,
  LoadTestLatencyBucket,
  LoadTestRunSummary,
  LoadTestSample,
  LoadTestTimeseriesPoint,
} from './types';
import { computeRampUpState } from './loadTestRamp';

export {
  buildPlannedRampCurve,
  clampLoadTestConfig,
  computeRampUpState,
  computeWorkerStartDelayMs,
  networkLogsToReplayTargets,
  sanitizeReplayHeaders,
  validateLoadTestTargetUrl,
} from './loadTestRamp';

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

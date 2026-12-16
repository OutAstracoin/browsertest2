import { isPrivateOrBlockedHost } from './networkSafety';
import type {
  LoadTestConfig,
  LoadTestPhase,
  LoadTestRequestTarget,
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

  if (isPrivateOrBlockedHost(hostLower)) {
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

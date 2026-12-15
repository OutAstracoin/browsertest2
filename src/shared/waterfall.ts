import type { NetworkLogEntry } from './types';

export type WaterfallLatencyTier = 'fast' | 'moderate' | 'slow' | 'error';

export interface WaterfallBarPoint {
  id: string;
  index: number;
  method: string;
  url: string;
  host: string;
  path: string;
  shortLabel: string;
  status: number;
  route: string;
  offsetMs: number;
  durationMs: number;
  endMs: number;
  sizeBytes: number;
  tier: WaterfallLatencyTier;
  blocked: boolean;
}

export interface WaterfallSummary {
  totalRequests: number;
  plottedRequests: number;
  totalSpanMs: number;
  avgMs: number;
  p95Ms: number;
  slowCount: number;
  errorCount: number;
  slowestBar: WaterfallBarPoint | null;
  topBottlenecks: WaterfallBarPoint[];
}

export interface WaterfallDataset {
  bars: WaterfallBarPoint[];
  summary: WaterfallSummary;
}

function compactPathLabel(method: string, path: string, host: string): string {
  const cleanPath = (path || '/').trim() || '/';
  const raw = `${method.toUpperCase()} ${cleanPath}`;
  if (raw.length <= 34) return raw;
  if (cleanPath === '/' && host) {
    const withHost = `${method.toUpperCase()} ${host}`;
    return withHost.length <= 34 ? withHost : `${withHost.slice(0, 31)}...`;
  }
  return `${raw.slice(0, 31)}...`;
}

function classifyTier(entry: NetworkLogEntry, durationMs: number): WaterfallLatencyTier {
  if (entry.blocked || entry.status >= 400 || entry.status === 0) return 'error';
  if (durationMs >= 300) return 'slow';
  if (durationMs >= 100) return 'moderate';
  return 'fast';
}

export function buildNetworkWaterfallData(
  entries: NetworkLogEntry[],
  maxBars = 36,
): WaterfallDataset {
  const valid = (entries || []).filter((e) => e.method.toUpperCase() !== 'CONNECT');

  if (valid.length === 0) {
    return {
      bars: [],
      summary: {
        totalRequests: 0,
        plottedRequests: 0,
        totalSpanMs: 0,
        avgMs: 0,
        p95Ms: 0,
        slowCount: 0,
        errorCount: 0,
        slowestBar: null,
        topBottlenecks: [],
      },
    };
  }

  const withTiming = valid.map((entry) => {
    const parsedEnd = Date.parse(entry.timestamp);
    const endTimestampMs = Number.isFinite(parsedEnd) ? parsedEnd : 0;
    const durationMs = Math.max(1, Math.round(entry.durationMs || 0));
    const startTimestampMs = endTimestampMs - durationMs;
    return { entry, startTimestampMs, durationMs };
  });

  // Order chronologically oldest -> newest
  withTiming.sort((a, b) => a.startTimestampMs - b.startTimestampMs);

  const sliced = withTiming.length > maxBars ? withTiming.slice(withTiming.length - maxBars) : withTiming;
  const minStart = Math.min(...sliced.map((item) => item.startTimestampMs));

  const bars: WaterfallBarPoint[] = sliced.map((item, idx) => {
    const offsetMs = Math.max(0, Math.round(item.startTimestampMs - minStart));
    const durationMs = item.durationMs;
    const e = item.entry;
    return {
      id: e.id,
      index: idx + 1,
      method: e.method.toUpperCase(),
      url: e.url,
      host: e.host,
      path: e.path || '/',
      shortLabel: compactPathLabel(e.method, e.path || e.url, e.host),
      status: e.status,
      route: e.route,
      offsetMs,
      durationMs,
      endMs: offsetMs + durationMs,
      sizeBytes: e.sizeBytes || 0,
      tier: classifyTier(e, durationMs),
      blocked: Boolean(e.blocked),
    };
  });

  const allDurations = valid.map((e) => Math.max(1, Math.round(e.durationMs || 0))).sort((a, b) => a - b);
  const sum = allDurations.reduce((acc, d) => acc + d, 0);
  const p95Idx = Math.min(allDurations.length - 1, Math.max(0, Math.ceil(allDurations.length * 0.95) - 1));
  const slowCount = valid.filter((e) => (e.durationMs || 0) >= 300).length;
  const errorCount = valid.filter((e) => e.blocked || e.status >= 400 || e.status === 0).length;
  const totalSpanMs = bars.reduce((max, b) => Math.max(max, b.endMs), 0);
  const sortedByLatency = [...bars].sort((a, b) => b.durationMs - a.durationMs);

  return {
    bars,
    summary: {
      totalRequests: valid.length,
      plottedRequests: bars.length,
      totalSpanMs,
      avgMs: Math.round(sum / allDurations.length),
      p95Ms: allDurations[p95Idx],
      slowCount,
      errorCount,
      slowestBar: sortedByLatency[0] || null,
      topBottlenecks: sortedByLatency.slice(0, 3),
    },
  };
}

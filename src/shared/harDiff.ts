import type { HarArchive, HarEntry } from './har';
import {
  buildHarMatchKey,
  buildPayloadDiff,
  diffHarHeaderLists,
  parseHarArchiveJson,
  type HarDiffLine,
  type HarDiffMatchMode,
  type HarHeaderDelta,
  type HarPayloadDiff,
} from './harDiffCore';

export type { HarDiffMatchMode, HarHeaderDelta, HarDiffLine, HarPayloadDiff };
export { parseHarArchiveJson, buildHarMatchKey, diffHarHeaderLists };

export interface HarDiffOptions {
  matchMode?: HarDiffMatchMode;
  latencyThresholdMs?: number;
  latencyThresholdPct?: number;
  redactSensitiveHeaders?: boolean;
}

export interface HarDiffEntryResult {
  id: string;
  changeType: 'added' | 'removed' | 'modified' | 'unchanged';
  method: string;
  matchKey: string;
  displayPath: string;
  occurrence: number;
  baselineUrl?: string;
  candidateUrl?: string;
  baselineStatus?: number;
  candidateStatus?: number;
  statusChanged: boolean;
  statusRegression: boolean;
  baselineTimeMs?: number;
  candidateTimeMs?: number;
  latencyDeltaMs: number;
  latencyPctChange: number | null;
  latencyRegression: boolean;
  latencyImproved: boolean;
  headerDiffs: HarHeaderDelta[];
  requestHeaderDiffs: HarHeaderDelta[];
  payloadDiff: HarPayloadDiff;
  severity: 'critical' | 'warning' | 'info' | 'none';
}

export interface HarDiffSummary {
  baselineTitle: string;
  candidateTitle: string;
  baselineCount: number;
  candidateCount: number;
  matchedCount: number;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  unchangedCount: number;
  statusChangesCount: number;
  statusRegressionsCount: number;
  headerChangesCount: number;
  payloadChangesCount: number;
  latencyRegressionsCount: number;
  latencyImprovementsCount: number;
  avgLatencyBaselineMs: number;
  avgLatencyCandidateMs: number;
  avgLatencyDeltaMs: number;
}

export interface HarDiffReport {
  summary: HarDiffSummary;
  entries: HarDiffEntryResult[];
}

const VOLATILE_IGNORED_HEADERS = new Set(['date', 'etag', 'x-request-id', 'x-trace-id', 'cf-ray']);

function isStatusRegression(baselineStatus: number, candidateStatus: number): boolean {
  if (baselineStatus === candidateStatus) return false;
  if (baselineStatus < 400 && candidateStatus >= 400) return true;
  if (baselineStatus >= 400 && baselineStatus < 500 && candidateStatus >= 500) return true;
  return false;
}

function buildRemovedEntryResult(
  id: string,
  method: string,
  matchKey: string,
  displayPath: string,
  occurrence: number,
  baseEntry: HarEntry,
): HarDiffEntryResult {
  const baselineTimeMs = Math.round(Number(baseEntry.time) || 0);
  return {
    id,
    changeType: 'removed',
    method,
    matchKey,
    displayPath,
    occurrence,
    baselineUrl: baseEntry.request?.url,
    baselineStatus: Number(baseEntry.response?.status) || 0,
    statusChanged: true,
    statusRegression: false,
    baselineTimeMs,
    latencyDeltaMs: -baselineTimeMs,
    latencyPctChange: null,
    latencyRegression: false,
    latencyImproved: false,
    headerDiffs: [],
    requestHeaderDiffs: [],
    payloadDiff: buildPayloadDiff(baseEntry, undefined),
    severity: 'warning',
  };
}

function buildAddedEntryResult(
  id: string,
  method: string,
  matchKey: string,
  displayPath: string,
  occurrence: number,
  candEntry: HarEntry,
): HarDiffEntryResult {
  const candidateTimeMs = Math.round(Math.max(0, Number(candEntry.time) || 0));
  return {
    id,
    changeType: 'added',
    method,
    matchKey,
    displayPath,
    occurrence,
    candidateUrl: candEntry.request?.url,
    candidateStatus: Number(candEntry.response?.status) || 0,
    statusChanged: true,
    statusRegression: false,
    candidateTimeMs,
    latencyDeltaMs: candidateTimeMs,
    latencyPctChange: null,
    latencyRegression: false,
    latencyImproved: false,
    headerDiffs: [],
    requestHeaderDiffs: [],
    payloadDiff: buildPayloadDiff(undefined, candEntry),
    severity: 'info',
  };
}

function compareMatchedEntries(params: {
  id: string;
  method: string;
  matchKey: string;
  displayPath: string;
  occurrence: number;
  baseEntry: HarEntry;
  candEntry: HarEntry;
  latencyThresholdMs: number;
  latencyThresholdPct: number;
  redactSensitive: boolean;
}): HarDiffEntryResult {
  const {
    id,
    method,
    matchKey,
    displayPath,
    occurrence,
    baseEntry,
    candEntry,
    latencyThresholdMs,
    latencyThresholdPct,
    redactSensitive,
  } = params;

  const baselineStatus = Number(baseEntry.response?.status) || 0;
  const candidateStatus = Number(candEntry.response?.status) || 0;
  const statusChanged = baselineStatus !== candidateStatus;
  const statusReg = isStatusRegression(baselineStatus, candidateStatus);

  const baselineTimeMs = Math.round(Math.max(0, Number(baseEntry.time) || 0));
  const candidateTimeMs = Math.round(Math.max(0, Number(candEntry.time) || 0));
  const latencyDeltaMs = candidateTimeMs - baselineTimeMs;
  const latencyPctChange =
    baselineTimeMs > 0 ? Math.round((latencyDeltaMs / baselineTimeMs) * 1000) / 10 : null;

  const latencyRegression =
    latencyDeltaMs >= latencyThresholdMs &&
    (latencyPctChange === null ? latencyDeltaMs > 0 : latencyPctChange >= latencyThresholdPct);
  const latencyImproved =
    latencyDeltaMs <= -latencyThresholdMs &&
    latencyPctChange !== null &&
    latencyPctChange <= -latencyThresholdPct;

  const allRespHeaderDiffs = diffHarHeaderLists(
    baseEntry.response?.headers,
    candEntry.response?.headers,
    redactSensitive,
  );
  const meaningfulHeaderDiffs = allRespHeaderDiffs.filter(
    (h) => !VOLATILE_IGNORED_HEADERS.has(h.name.toLowerCase()),
  );
  const requestHeaderDiffs = diffHarHeaderLists(
    baseEntry.request?.headers,
    candEntry.request?.headers,
    redactSensitive,
  );

  const payloadDiff = buildPayloadDiff(baseEntry, candEntry);

  const isModified =
    statusChanged ||
    meaningfulHeaderDiffs.length > 0 ||
    payloadDiff.textChanged ||
    payloadDiff.mimeChanged ||
    latencyRegression;

  let severity: HarDiffEntryResult['severity'] = 'none';
  if (statusReg || (latencyRegression && candidateTimeMs >= baselineTimeMs * 2)) {
    severity = 'critical';
  } else if (latencyRegression || statusChanged || meaningfulHeaderDiffs.length > 0 || payloadDiff.textChanged) {
    severity = 'warning';
  } else if (latencyImproved || allRespHeaderDiffs.length > 0) {
    severity = 'info';
  }

  return {
    id,
    changeType: isModified ? 'modified' : 'unchanged',
    method,
    matchKey,
    displayPath,
    occurrence,
    baselineUrl: baseEntry.request?.url,
    candidateUrl: candEntry.request?.url,
    baselineStatus,
    candidateStatus,
    statusChanged,
    statusRegression: statusReg,
    baselineTimeMs,
    candidateTimeMs,
    latencyDeltaMs,
    latencyPctChange,
    latencyRegression,
    latencyImproved,
    headerDiffs: allRespHeaderDiffs,
    requestHeaderDiffs,
    payloadDiff,
    severity,
  };
}

function summarizeHarDiff(
  baseline: HarArchive,
  candidate: HarArchive,
  baseEntries: HarEntry[],
  candEntries: HarEntry[],
  results: HarDiffEntryResult[],
): HarDiffSummary {
  const matched = results.filter((r) => r.changeType === 'modified' || r.changeType === 'unchanged');
  const avgBase =
    baseEntries.length > 0
      ? Math.round(baseEntries.reduce((s, e) => s + Math.max(0, Number(e.time) || 0), 0) / baseEntries.length)
      : 0;
  const avgCand =
    candEntries.length > 0
      ? Math.round(candEntries.reduce((s, e) => s + Math.max(0, Number(e.time) || 0), 0) / candEntries.length)
      : 0;

  return {
    baselineTitle: baseline.log.pages?.[0]?.title || 'Baseline Session',
    candidateTitle: candidate.log.pages?.[0]?.title || 'Candidate Session',
    baselineCount: baseEntries.length,
    candidateCount: candEntries.length,
    matchedCount: matched.length,
    addedCount: results.filter((r) => r.changeType === 'added').length,
    removedCount: results.filter((r) => r.changeType === 'removed').length,
    modifiedCount: results.filter((r) => r.changeType === 'modified').length,
    unchangedCount: results.filter((r) => r.changeType === 'unchanged').length,
    statusChangesCount: matched.filter((r) => r.statusChanged).length,
    statusRegressionsCount: matched.filter((r) => r.statusRegression).length,
    headerChangesCount: matched.filter((r) => r.headerDiffs.length > 0).length,
    payloadChangesCount: matched.filter((r) => r.payloadDiff.textChanged || r.payloadDiff.mimeChanged).length,
    latencyRegressionsCount: matched.filter((r) => r.latencyRegression).length,
    latencyImprovementsCount: matched.filter((r) => r.latencyImproved).length,
    avgLatencyBaselineMs: avgBase,
    avgLatencyCandidateMs: avgCand,
    avgLatencyDeltaMs: avgCand - avgBase,
  };
}

export function diffHarArchives(
  baseline: HarArchive,
  candidate: HarArchive,
  options: HarDiffOptions = {},
): HarDiffReport {
  const matchMode = options.matchMode || 'path-and-query';
  const latencyThresholdMs = Math.max(0, Number(options.latencyThresholdMs ?? 50));
  const latencyThresholdPct = Math.max(0, Number(options.latencyThresholdPct ?? 25));
  const redactSensitive = options.redactSensitiveHeaders ?? true;

  const baseEntries = Array.isArray(baseline?.log?.entries) ? baseline.log.entries : [];
  const candEntries = Array.isArray(candidate?.log?.entries) ? candidate.log.entries : [];

  const candQueues = new Map<string, HarEntry[]>();
  for (const entry of candEntries) {
    const { key } = buildHarMatchKey(entry.request?.method || 'GET', entry.request?.url || '/', matchMode);
    const list = candQueues.get(key) || [];
    list.push(entry);
    candQueues.set(key, list);
  }

  const keySeenCount = new Map<string, number>();
  const results: HarDiffEntryResult[] = [];
  let seq = 0;

  for (const baseEntry of baseEntries) {
    const method = (baseEntry.request?.method || 'GET').toUpperCase();
    const { key, displayPath } = buildHarMatchKey(method, baseEntry.request?.url || '/', matchMode);
    const occurrence = (keySeenCount.get(key) || 0) + 1;
    keySeenCount.set(key, occurrence);

    const queue = candQueues.get(key);
    const candEntry = queue && queue.length > 0 ? queue.shift() : undefined;

    if (!candEntry) {
      results.push(buildRemovedEntryResult(`diff-${++seq}`, method, key, displayPath, occurrence, baseEntry));
      continue;
    }

    results.push(
      compareMatchedEntries({
        id: `diff-${++seq}`,
        method,
        matchKey: key,
        displayPath,
        occurrence,
        baseEntry,
        candEntry,
        latencyThresholdMs,
        latencyThresholdPct,
        redactSensitive,
      }),
    );
  }

  // Remaining unmatched candidate entries are 'added'
  for (const entry of candEntries) {
    const method = (entry.request?.method || 'GET').toUpperCase();
    const { key, displayPath } = buildHarMatchKey(method, entry.request?.url || '/', matchMode);
    const queue = candQueues.get(key);
    if (!queue || !queue.includes(entry)) continue;
    const idx = queue.indexOf(entry);
    if (idx !== -1) queue.splice(idx, 1);

    const occurrence = (keySeenCount.get(key) || 0) + 1;
    keySeenCount.set(key, occurrence);
    results.push(buildAddedEntryResult(`diff-${++seq}`, method, key, displayPath, occurrence, entry));
  }

  return {
    summary: summarizeHarDiff(baseline, candidate, baseEntries, candEntries, results),
    entries: results,
  };
}

export { createSampleHarDiffPair } from './harDiffSamples';

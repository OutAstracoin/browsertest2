import type { HarArchive, HarEntry, HarNameValuePair } from './har';

export type HarDiffMatchMode = 'path-and-query' | 'path-only' | 'full-url';

export interface HarDiffOptions {
  matchMode?: HarDiffMatchMode;
  latencyThresholdMs?: number;
  latencyThresholdPct?: number;
  redactSensitiveHeaders?: boolean;
}

export interface HarHeaderDelta {
  name: string;
  kind: 'added' | 'removed' | 'changed';
  baselineValue?: string;
  candidateValue?: string;
}

export interface HarDiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

export interface HarPayloadDiff {
  baselineBytes: number;
  candidateBytes: number;
  deltaBytes: number;
  baselineMime: string;
  candidateMime: string;
  mimeChanged: boolean;
  textChanged: boolean;
  diffLines: HarDiffLine[];
  baselinePreview: string;
  candidatePreview: string;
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

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
]);

const VOLATILE_IGNORED_HEADERS = new Set(['date', 'etag', 'x-request-id', 'x-trace-id', 'cf-ray']);

export function parseHarArchiveJson(raw: string): { valid: boolean; archive?: HarArchive; error?: string } {
  try {
    const parsed = JSON.parse(raw) as Partial<HarArchive>;
    if (!parsed || typeof parsed !== 'object' || !parsed.log || !Array.isArray(parsed.log.entries)) {
      return { valid: false, error: 'Invalid HAR 1.2 JSON: missing log.entries array.' };
    }
    return { valid: true, archive: parsed as HarArchive };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? `Failed to parse HAR JSON: ${err.message}` : 'Invalid JSON file.',
    };
  }
}

export function buildHarMatchKey(
  method: string,
  rawUrl: string,
  mode: HarDiffMatchMode = 'path-and-query',
): { key: string; displayPath: string } {
  const upperMethod = (method || 'GET').toUpperCase();
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    if (mode === 'path-only') {
      return {
        key: `${upperMethod} ${parsed.pathname}`,
        displayPath: parsed.pathname,
      };
    }
    if (mode === 'full-url') {
      const full = `${parsed.origin}${parsed.pathname}${parsed.search}`;
      return {
        key: `${upperMethod} ${full}`,
        displayPath: `${parsed.host}${parsed.pathname}${parsed.search}`,
      };
    }
    const pathAndQuery = `${parsed.pathname}${parsed.search}`;
    return {
      key: `${upperMethod} ${pathAndQuery}`,
      displayPath: pathAndQuery,
    };
  } catch {
    return {
      key: `${upperMethod} ${rawUrl}`,
      displayPath: rawUrl,
    };
  }
}

function maskHeaderValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '[REDACTED]';
  if (trimmed.length <= 10) return `[REDACTED len=${trimmed.length}]`;
  return `${trimmed.slice(0, 4)}***${trimmed.slice(-4)} (len=${trimmed.length})`;
}

function normalizeHeaderMap(
  pairs: HarNameValuePair[] | undefined,
  redactSensitive: boolean,
): Map<string, { displayName: string; value: string; fingerprint: string }> {
  const map = new Map<string, { displayName: string; value: string; fingerprint: string }>();
  if (!Array.isArray(pairs)) return map;
  for (const item of pairs) {
    const rawName = String(item?.name || '').trim();
    if (!rawName) continue;
    const lower = rawName.toLowerCase();
    const rawVal = String(item?.value ?? '');
    const displayVal = redactSensitive && SENSITIVE_HEADER_NAMES.has(lower) ? maskHeaderValue(rawVal) : rawVal;
    const prev = map.get(lower);
    if (prev) {
      map.set(lower, {
        displayName: prev.displayName,
        value: `${prev.value}; ${displayVal}`,
        fingerprint: `${prev.fingerprint}; ${rawVal}`,
      });
    } else {
      map.set(lower, { displayName: rawName, value: displayVal, fingerprint: rawVal });
    }
  }
  return map;
}

export function diffHarHeaderLists(
  baselineHeaders: HarNameValuePair[] | undefined,
  candidateHeaders: HarNameValuePair[] | undefined,
  redactSensitive = true,
): HarHeaderDelta[] {
  const baseMap = normalizeHeaderMap(baselineHeaders, redactSensitive);
  const candMap = normalizeHeaderMap(candidateHeaders, redactSensitive);
  const keys = Array.from(new Set([...baseMap.keys(), ...candMap.keys()])).sort();
  const deltas: HarHeaderDelta[] = [];

  for (const key of keys) {
    const a = baseMap.get(key);
    const b = candMap.get(key);
    if (!a && b) {
      deltas.push({ name: b.displayName, kind: 'added', candidateValue: b.value });
    } else if (a && !b) {
      deltas.push({ name: a.displayName, kind: 'removed', baselineValue: a.value });
    } else if (a && b && a.fingerprint !== b.fingerprint) {
      deltas.push({
        name: b.displayName,
        kind: 'changed',
        baselineValue: a.value,
        candidateValue: b.value,
      });
    }
  }
  return deltas;
}

function formatBodyForDiff(text: string | undefined, mime: string): string {
  if (!text) return '';
  const trimmed = text.trim();
  if (/json/i.test(mime) || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}

function computeLineDiff(beforeText: string, afterText: string, maxLines = 120): HarDiffLine[] {
  if (!beforeText && !afterText) return [];
  const aLines = beforeText ? beforeText.split(/\r?\n/).slice(0, maxLines) : [];
  const bLines = afterText ? afterText.split(/\r?\n/).slice(0, maxLines) : [];

  const m = aLines.length;
  const n = bLines.length;
  if (m === 0) return bLines.map((text) => ({ type: 'added', text }));
  if (n === 0) return aLines.map((text) => ({ type: 'removed', text }));

  // Classic LCS DP over bounded line count
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        aLines[i] === bLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const result: HarDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aLines[i] === bLines[j]) {
      result.push({ type: 'same', text: aLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'removed', text: aLines[i] });
      i++;
    } else {
      result.push({ type: 'added', text: bLines[j] });
      j++;
    }
  }
  while (i < m) result.push({ type: 'removed', text: aLines[i++] });
  while (j < n) result.push({ type: 'added', text: bLines[j++] });
  return result;
}

function getEntryBodySize(entry: HarEntry | undefined): number {
  if (!entry) return 0;
  const contentSize = Number(entry.response?.content?.size);
  if (Number.isFinite(contentSize) && contentSize > 0) return contentSize;
  const text = entry.response?.content?.text;
  if (typeof text === 'string' && text.length > 0) {
    return new TextEncoder().encode(text).length;
  }
  return Math.max(0, Number(entry.response?.bodySize) || 0);
}

function buildPayloadDiff(baseEntry: HarEntry | undefined, candEntry: HarEntry | undefined): HarPayloadDiff {
  const baselineBytes = getEntryBodySize(baseEntry);
  const candidateBytes = getEntryBodySize(candEntry);
  const baselineMime = baseEntry?.response?.content?.mimeType || '';
  const candidateMime = candEntry?.response?.content?.mimeType || '';
  const baselinePreview = formatBodyForDiff(baseEntry?.response?.content?.text, baselineMime);
  const candidatePreview = formatBodyForDiff(candEntry?.response?.content?.text, candidateMime);

  const mimeChanged = Boolean(baseEntry && candEntry && baselineMime !== candidateMime);
  const textChanged = Boolean(
    baseEntry && candEntry && (baselinePreview !== candidatePreview || baselineBytes !== candidateBytes),
  );

  const diffLines =
    baseEntry && candEntry && baselinePreview === candidatePreview
      ? []
      : computeLineDiff(baselinePreview, candidatePreview);

  return {
    baselineBytes,
    candidateBytes,
    deltaBytes: candidateBytes - baselineBytes,
    baselineMime,
    candidateMime,
    mimeChanged,
    textChanged,
    diffLines,
    baselinePreview,
    candidatePreview,
  };
}

function isStatusRegression(baselineStatus: number, candidateStatus: number): boolean {
  if (baselineStatus === candidateStatus) return false;
  if (baselineStatus < 400 && candidateStatus >= 400) return true;
  if (baselineStatus >= 400 && baselineStatus < 500 && candidateStatus >= 500) return true;
  return false;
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
      results.push({
        id: `diff-${++seq}`,
        changeType: 'removed',
        method,
        matchKey: key,
        displayPath,
        occurrence,
        baselineUrl: baseEntry.request?.url,
        baselineStatus: Number(baseEntry.response?.status) || 0,
        statusChanged: true,
        statusRegression: false,
        baselineTimeMs: Math.round(Number(baseEntry.time) || 0),
        latencyDeltaMs: -(Math.round(Number(baseEntry.time) || 0)),
        latencyPctChange: null,
        latencyRegression: false,
        latencyImproved: false,
        headerDiffs: [],
        requestHeaderDiffs: [],
        payloadDiff: buildPayloadDiff(baseEntry, undefined),
        severity: 'warning',
      });
      continue;
    }

    const baselineStatus = Number(baseEntry.response?.status) || 0;
    const candidateStatus = Number(candEntry.response?.status) || 0;
    const statusChanged = baselineStatus !== candidateStatus;
    const statusReg = isStatusRegression(baselineStatus, candidateStatus);

    const baselineTimeMs = Math.round(Math.max(0, Number(baseEntry.time) || 0));
    const candidateTimeMs = Math.round(Math.max(0, Number(candEntry.time) || 0));
    const latencyDeltaMs = candidateTimeMs - baselineTimeMs;
    const latencyPctChange =
      baselineTimeMs > 0 ? Math.round(((latencyDeltaMs / baselineTimeMs) * 1000)) / 10 : null;

    const latencyRegression =
      latencyDeltaMs >= latencyThresholdMs &&
      (latencyPctChange === null ? latencyDeltaMs > 0 : latencyPctChange >= latencyThresholdPct);
    const latencyImproved =
      latencyDeltaMs <= -latencyThresholdMs &&
      (latencyPctChange !== null && latencyPctChange <= -latencyThresholdPct);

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

    results.push({
      id: `diff-${++seq}`,
      changeType: isModified ? 'modified' : 'unchanged',
      method,
      matchKey: key,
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
    });
  }

  // Remaining unmatched candidate entries are 'added'
  for (const entry of candEntries) {
    const method = (entry.request?.method || 'GET').toUpperCase();
    const { key, displayPath } = buildHarMatchKey(method, entry.request?.url || '/', matchMode);
    const queue = candQueues.get(key);
    if (!queue || !queue.includes(entry)) continue;
    // Consume only once
    const idx = queue.indexOf(entry);
    if (idx !== -1) queue.splice(idx, 1);

    const occurrence = (keySeenCount.get(key) || 0) + 1;
    keySeenCount.set(key, occurrence);
    const candidateTimeMs = Math.round(Math.max(0, Number(entry.time) || 0));

    results.push({
      id: `diff-${++seq}`,
      changeType: 'added',
      method,
      matchKey: key,
      displayPath,
      occurrence,
      candidateUrl: entry.request?.url,
      candidateStatus: Number(entry.response?.status) || 0,
      statusChanged: true,
      statusRegression: false,
      candidateTimeMs,
      latencyDeltaMs: candidateTimeMs,
      latencyPctChange: null,
      latencyRegression: false,
      latencyImproved: false,
      headerDiffs: [],
      requestHeaderDiffs: [],
      payloadDiff: buildPayloadDiff(undefined, entry),
      severity: 'info',
    });
  }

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
    summary: {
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
    },
    entries: results,
  };
}

export function createSampleHarDiffPair(): { baseline: HarArchive; candidate: HarArchive } {
  const baseTs = '2026-12-14T10:00:00.000Z';
  const candTs = '2026-12-14T11:30:00.000Z';

  const makeEntry = (opts: {
    method: string;
    url: string;
    status: number;
    statusText: string;
    time: number;
    ts: string;
    resHeaders: HarNameValuePair[];
    body: string;
  }): HarEntry => ({
    pageref: 'page_1',
    startedDateTime: opts.ts,
    time: opts.time,
    request: {
      method: opts.method,
      url: opts.url,
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: [{ name: 'Accept', value: 'application/json' }],
      queryString: [],
      headersSize: -1,
      bodySize: 0,
    },
    response: {
      status: opts.status,
      statusText: opts.statusText,
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: opts.resHeaders,
      content: {
        size: new TextEncoder().encode(opts.body).length,
        mimeType: 'application/json',
        text: opts.body,
      },
      redirectURL: '',
      headersSize: -1,
      bodySize: new TextEncoder().encode(opts.body).length,
    },
    cache: {},
    timings: { send: 0, wait: opts.time, receive: 0 },
  });

  const baseline: HarArchive = {
    log: {
      version: '1.2',
      creator: { name: 'PrismQA Chromium Workbench', version: '1.0.0' },
      pages: [
        {
          id: 'page_1',
          startedDateTime: baseTs,
          title: 'Baseline v2.4.0 Staging Release',
          pageTimings: { onContentLoad: 210, onLoad: 430 },
        },
      ],
      entries: [
        makeEntry({
          method: 'GET',
          url: 'http://127.0.0.1:3000/api/sandbox/catalog',
          status: 200,
          statusText: 'OK',
          time: 38,
          ts: baseTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Cache-Control', value: 'public, max-age=60' },
            { name: 'X-Release-Version', value: 'v2.4.0' },
          ],
          body: JSON.stringify({
            items: [
              { id: 'pro-probe', price: 149, inStock: true },
              { id: 'proxy-node', price: 89, inStock: true },
            ],
            total: 2,
          }),
        }),
        makeEntry({
          method: 'POST',
          url: 'http://127.0.0.1:3000/api/sandbox/login',
          status: 200,
          statusText: 'OK',
          time: 52,
          ts: baseTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'X-RateLimit-Remaining', value: '59' },
          ],
          body: JSON.stringify({ authenticated: true, role: 'qa-engineer' }),
        }),
        makeEntry({
          method: 'GET',
          url: 'http://127.0.0.1:3000/api/sandbox/echo-headers',
          status: 200,
          statusText: 'OK',
          time: 24,
          ts: baseTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ ok: true, region: 'us-west-2' }),
        }),
        makeEntry({
          method: 'GET',
          url: 'http://127.0.0.1:3000/api/sandbox/legacy-metrics',
          status: 200,
          statusText: 'OK',
          time: 31,
          ts: baseTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ deprecated: false }),
        }),
      ],
    },
  };

  const candidate: HarArchive = {
    log: {
      version: '1.2',
      creator: { name: 'PrismQA Chromium Workbench', version: '1.0.0' },
      pages: [
        {
          id: 'page_1',
          startedDateTime: candTs,
          title: 'Candidate v2.5.0-rc1 Build',
          pageTimings: { onContentLoad: 380, onLoad: 790 },
        },
      ],
      entries: [
        makeEntry({
          method: 'GET',
          url: 'https://staging.prismqa.local/api/sandbox/catalog',
          status: 200,
          statusText: 'OK',
          time: 295,
          ts: candTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Cache-Control', value: 'no-store' },
            { name: 'X-Release-Version', value: 'v2.5.0-rc1' },
            { name: 'X-Cache-Bypass', value: 'miss' },
          ],
          body: JSON.stringify({
            items: [
              { id: 'pro-probe', price: 159, inStock: true },
              { id: 'proxy-node', price: 89, inStock: false },
            ],
            total: 2,
          }),
        }),
        makeEntry({
          method: 'POST',
          url: 'https://staging.prismqa.local/api/sandbox/login',
          status: 503,
          statusText: 'Service Unavailable',
          time: 410,
          ts: candTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Retry-After', value: '15' },
          ],
          body: JSON.stringify({ authenticated: false, error: 'Upstream auth pool exhausted' }),
        }),
        makeEntry({
          method: 'GET',
          url: 'https://staging.prismqa.local/api/sandbox/echo-headers',
          status: 200,
          statusText: 'OK',
          time: 22,
          ts: candTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ ok: true, region: 'us-west-2' }),
        }),
        makeEntry({
          method: 'POST',
          url: 'https://staging.prismqa.local/api/sandbox/graphql',
          status: 200,
          statusText: 'OK',
          time: 44,
          ts: candTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ data: { ping: 'pong' } }),
        }),
      ],
    },
  };

  return { baseline, candidate };
}

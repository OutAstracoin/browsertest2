import { maskOAuthToken } from './oauth';
import type { NetworkLogEntry } from './types';

export type FieldDiffStatus = 'same' | 'added' | 'removed' | 'changed';

export interface AlignedKeyValueRow {
  key: string;
  valueA?: string;
  valueB?: string;
  status: FieldDiffStatus;
}

export interface HttpBodyDiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

export interface HttpBodyComparison {
  textA: string;
  textB: string;
  bytesA: number;
  bytesB: number;
  changed: boolean;
  diffLines: HttpBodyDiffLine[];
}

export interface HttpComparisonResult {
  entryA: NetworkLogEntry;
  entryB: NetworkLogEntry;
  methodChanged: boolean;
  urlChanged: boolean;
  statusChanged: boolean;
  statusRegression: boolean;
  latencyDeltaMs: number;
  latencyPctChange: number | null;
  sizeDeltaBytes: number;
  queryParams: AlignedKeyValueRow[];
  requestHeaders: AlignedKeyValueRow[];
  responseHeaders: AlignedKeyValueRow[];
  requestBody: HttpBodyComparison;
  responseBody: HttpBodyComparison;
  counts: {
    queryDiffs: number;
    reqHeaderDiffs: number;
    resHeaderDiffs: number;
    bodyDiffs: number;
  };
}

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
]);

function maskValueIfSensitive(keyLower: string, raw: string, redactSensitive: boolean): string {
  if (!redactSensitive || !SENSITIVE_HEADER_KEYS.has(keyLower)) {
    return raw;
  }
  const str = String(raw || '').trim();
  if (!str) return '[REDACTED]';
  if (str.startsWith('[REDACTED')) return str;
  return `[REDACTED ${maskOAuthToken(str)}]`;
}

function alignKeyValueMaps(
  mapA: Record<string, string>,
  mapB: Record<string, string>,
  redactSensitive: boolean,
): AlignedKeyValueRow[] {
  const normA = new Map<string, { displayKey: string; val: string; rawLower: string }>();
  const normB = new Map<string, { displayKey: string; val: string; rawLower: string }>();

  for (const [k, v] of Object.entries(mapA || {})) {
    const lower = k.toLowerCase();
    const masked = maskValueIfSensitive(lower, String(v ?? ''), redactSensitive);
    normA.set(lower, { displayKey: k, val: masked, rawLower: String(v ?? '') });
  }
  for (const [k, v] of Object.entries(mapB || {})) {
    const lower = k.toLowerCase();
    const masked = maskValueIfSensitive(lower, String(v ?? ''), redactSensitive);
    normB.set(lower, { displayKey: k, val: masked, rawLower: String(v ?? '') });
  }

  const allKeys = Array.from(new Set([...normA.keys(), ...normB.keys()])).sort();
  return allKeys.map((lower) => {
    const a = normA.get(lower);
    const b = normB.get(lower);
    if (a && !b) {
      return { key: a.displayKey, valueA: a.val, status: 'removed' };
    }
    if (!a && b) {
      return { key: b.displayKey, valueB: b.val, status: 'added' };
    }
    const status: FieldDiffStatus = a!.rawLower === b!.rawLower ? 'same' : 'changed';
    return {
      key: b?.displayKey || a!.displayKey,
      valueA: a!.val,
      valueB: b!.val,
      status,
    };
  });
}

function extractQueryMap(rawUrl: string): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const u = new URL(rawUrl, 'http://127.0.0.1');
    u.searchParams.forEach((v, k) => {
      out[k] = k in out ? `${out[k]}, ${v}` : v;
    });
  } catch {
    // Ignore malformed URLs
  }
  return out;
}

export function prettyFormatBody(raw?: string): string {
  const text = (raw || '').trim();
  if (!text) return '';
  if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}

export function computeLineDiff(textA: string, textB: string, maxLines = 180): HttpBodyDiffLine[] {
  if (!textA && !textB) return [];
  const linesA = textA ? textA.split(/\r?\n/).slice(0, maxLines) : [];
  const linesB = textB ? textB.split(/\r?\n/).slice(0, maxLines) : [];

  const m = linesA.length;
  const n = linesB.length;
  // LCS table for clean readable line diffs
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (linesA[i] === linesB[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: HttpBodyDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (linesA[i] === linesB[j]) {
      out.push({ type: 'same', text: linesA[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'removed', text: linesA[i] });
      i++;
    } else {
      out.push({ type: 'added', text: linesB[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ type: 'removed', text: linesA[i++] });
  }
  while (j < n) {
    out.push({ type: 'added', text: linesB[j++] });
  }
  return out;
}

function compareBodies(rawA?: string, rawB?: string): HttpBodyComparison {
  const textA = prettyFormatBody(rawA);
  const textB = prettyFormatBody(rawB);
  const diffLines = computeLineDiff(textA, textB);
  return {
    textA,
    textB,
    bytesA: (rawA || '').length,
    bytesB: (rawB || '').length,
    changed: textA !== textB,
    diffLines,
  };
}

export function compareNetworkEntries(
  entryA: NetworkLogEntry,
  entryB: NetworkLogEntry,
  options: { redactSensitive?: boolean } = {},
): HttpComparisonResult {
  const redactSensitive = options.redactSensitive !== false;

  const queryParams = alignKeyValueMaps(
    extractQueryMap(entryA.url),
    extractQueryMap(entryB.url),
    false,
  );
  const requestHeaders = alignKeyValueMaps(entryA.requestHeaders, entryB.requestHeaders, redactSensitive);
  const responseHeaders = alignKeyValueMaps(entryA.responseHeaders, entryB.responseHeaders, redactSensitive);

  const requestBody = compareBodies(entryA.requestBody, entryB.requestBody);
  const responseBody = compareBodies(entryA.responseBodySnippet, entryB.responseBodySnippet);

  const latencyDeltaMs = Math.round((entryB.durationMs || 0) - (entryA.durationMs || 0));
  const latencyPctChange =
    entryA.durationMs > 0
      ? Math.round(((entryB.durationMs - entryA.durationMs) / entryA.durationMs) * 100)
      : null;

  const statusChanged = entryA.status !== entryB.status;
  const statusRegression = entryA.status < 400 && (entryB.status >= 400 || entryB.status === 0);

  return {
    entryA,
    entryB,
    methodChanged: entryA.method.toUpperCase() !== entryB.method.toUpperCase(),
    urlChanged: entryA.url !== entryB.url,
    statusChanged,
    statusRegression,
    latencyDeltaMs,
    latencyPctChange,
    sizeDeltaBytes: (entryB.sizeBytes || 0) - (entryA.sizeBytes || 0),
    queryParams,
    requestHeaders,
    responseHeaders,
    requestBody,
    responseBody,
    counts: {
      queryDiffs: queryParams.filter((r) => r.status !== 'same').length,
      reqHeaderDiffs: requestHeaders.filter((r) => r.status !== 'same').length,
      resHeaderDiffs: responseHeaders.filter((r) => r.status !== 'same').length,
      bodyDiffs: (requestBody.changed ? 1 : 0) + (responseBody.changed ? 1 : 0),
    },
  };
}

export function formatHttpComparisonMarkdown(diff: HttpComparisonResult): string {
  const lines = [
    '# PrismQA Side-by-Side HTTP Comparison Report',
    '',
    `- **Capture A (Left)**: \`${diff.entryA.method} ${diff.entryA.url}\` · HTTP ${diff.entryA.status} (${diff.entryA.durationMs}ms, ${diff.entryA.sizeBytes}B)`,
    `- **Capture B (Right)**: \`${diff.entryB.method} ${diff.entryB.url}\` · HTTP ${diff.entryB.status} (${diff.entryB.durationMs}ms, ${diff.entryB.sizeBytes}B)`,
    `- **Latency Delta**: ${diff.latencyDeltaMs >= 0 ? '+' : ''}${diff.latencyDeltaMs}ms`,
    `- **Diff Summary**: ${diff.counts.queryDiffs} query param change(s), ${diff.counts.reqHeaderDiffs} request header change(s), ${diff.counts.resHeaderDiffs} response header change(s)`,
    '',
  ];
  const changedRes = diff.responseHeaders.filter((h) => h.status !== 'same');
  if (changedRes.length > 0) {
    lines.push('## Response Header Changes');
    for (const h of changedRes) {
      lines.push(`- \`${h.key}\` (${h.status}): \`${h.valueA ?? '—'}\` -> \`${h.valueB ?? '—'}\``);
    }
    lines.push('');
  }
  if (diff.responseBody.changed) {
    lines.push('## Response Body Diff', '```diff');
    for (const d of diff.responseBody.diffLines.slice(0, 80)) {
      lines.push(`${d.type === 'added' ? '+' : d.type === 'removed' ? '-' : ' '} ${d.text}`);
    }
    lines.push('```');
  }
  return lines.join('\n');
}

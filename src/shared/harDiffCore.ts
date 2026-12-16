import type { HarArchive, HarEntry, HarNameValuePair } from './har';

export type HarDiffMatchMode = 'path-and-query' | 'path-only' | 'full-url';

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

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
]);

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

export function computeLineDiff(beforeText: string, afterText: string, maxLines = 120): HarDiffLine[] {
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

export function buildPayloadDiff(baseEntry: HarEntry | undefined, candEntry: HarEntry | undefined): HarPayloadDiff {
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

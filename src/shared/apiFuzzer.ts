import { FUZZ_PAYLOAD_CATALOG } from './apiFuzzerPayloads';
import { sanitizeReplayHeaders, validateLoadTestTargetUrl } from './loadTest';
import type {
  FuzzCategory,
  FuzzCaseResult,
  FuzzFindingSeverity,
  FuzzMutationCase,
  FuzzPayloadTemplate,
  FuzzRunConfig,
  FuzzRunSummary,
  FuzzSurface,
  NetworkLogEntry,
} from './types';

export { FUZZ_PAYLOAD_CATALOG };

const ERROR_LEAK_PATTERNS =
  /(SQLSTATE\[|SyntaxError:|ReferenceError:|TypeError:|RangeError:|Traceback \(most recent call last\)|at Object\.|PDOException|ORA-\d{5}|pg_query\(\))/i;

function injectQueryParam(baseUrl: string, paramName: string, value: string): string {
  const urlObj = new URL(baseUrl);
  urlObj.searchParams.set(paramName || 'q', value);
  return urlObj.toString();
}

function mutateJsonBody(
  baseBody: string | undefined,
  fieldName: string,
  payload: string,
  rawOverride?: boolean,
): string {
  if (rawOverride) {
    return payload;
  }
  let parsed: Record<string, unknown> = {};
  if (baseBody && baseBody.trim()) {
    try {
      const candidate = JSON.parse(baseBody) as unknown;
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsed = { ...(candidate as Record<string, unknown>) };
      }
    } catch {
      parsed = {};
    }
  }
  const targetKey = (fieldName || '').trim() || Object.keys(parsed)[0] || 'input';
  parsed[targetKey] = payload;
  return JSON.stringify(parsed);
}

export function clampFuzzConfig(raw: FuzzRunConfig): FuzzRunConfig {
  const categories = Array.isArray(raw.categories) && raw.categories.length > 0
    ? raw.categories
    : (['malformed', 'sqli', 'boundary'] as FuzzCategory[]);
  const surfaces = Array.isArray(raw.surfaces) && raw.surfaces.length > 0
    ? raw.surfaces
    : (['query'] as FuzzSurface[]);

  return {
    targetName: (raw.targetName || 'API Fuzz Target').trim(),
    method: (raw.method || 'GET').toUpperCase(),
    targetUrl: (raw.targetUrl || '').trim(),
    headers: sanitizeReplayHeaders(raw.headers || {}),
    baseBody: typeof raw.baseBody === 'string' ? raw.baseBody : undefined,
    queryParamName: (raw.queryParamName || 'q').trim() || 'q',
    bodyFieldName: (raw.bodyFieldName || 'id').trim() || 'id',
    headerTargetName: (raw.headerTargetName || 'X-Fuzz-Input').trim() || 'X-Fuzz-Input',
    categories,
    surfaces,
    customPayloads: Array.isArray(raw.customPayloads)
      ? raw.customPayloads.map((p) => String(p)).filter((p) => p.length > 0).slice(0, 25)
      : [],
    concurrency: Math.max(1, Math.min(8, Math.floor(Number(raw.concurrency) || 3))),
    timeoutMs: Math.max(500, Math.min(15000, Math.floor(Number(raw.timeoutMs) || 4000))),
    maxCases: Math.max(1, Math.min(80, Math.floor(Number(raw.maxCases) || 40))),
  };
}

export function buildFuzzCases(
  rawConfig: FuzzRunConfig,
  localOrigin = 'http://127.0.0.1:3000',
): { valid: boolean; error?: string; normalizedTargetUrl?: string; cases: FuzzMutationCase[] } {
  const config = clampFuzzConfig(rawConfig);
  const urlCheck = validateLoadTestTargetUrl(config.targetUrl, localOrigin);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return { valid: false, error: urlCheck.error || 'Invalid target URL', cases: [] };
  }

  const selectedTemplates: FuzzPayloadTemplate[] = FUZZ_PAYLOAD_CATALOG.filter((tpl) =>
    config.categories.includes(tpl.category),
  );

  if (config.categories.includes('custom')) {
    for (const [idx, customVal] of (config.customPayloads || []).entries()) {
      selectedTemplates.push({
        id: `custom-${idx + 1}`,
        category: 'custom',
        label: `Custom Probe #${idx + 1}`,
        payload: customVal,
        rationale: 'User-defined validation or boundary probe.',
      });
    }
  }

  if (selectedTemplates.length === 0) {
    return { valid: false, error: 'Select at least one fuzz category or provide custom payloads.', cases: [] };
  }

  const cases: FuzzMutationCase[] = [];
  let seq = 1;

  for (const surface of config.surfaces) {
    for (const tpl of selectedTemplates) {
      if (cases.length >= config.maxCases) break;

      let reqUrl = urlCheck.normalizedUrl;
      let reqMethod = config.method;
      const reqHeaders: Record<string, string> = { ...config.headers };
      let reqBody = config.baseBody;

      if (surface === 'query') {
        reqUrl = injectQueryParam(urlCheck.normalizedUrl, config.queryParamName, tpl.payload);
      } else if (surface === 'json-body') {
        if (reqMethod === 'GET' || reqMethod === 'HEAD') {
          reqMethod = 'POST';
        }
        reqHeaders['Content-Type'] = 'application/json';
        reqBody = mutateJsonBody(config.baseBody, config.bodyFieldName, tpl.payload, tpl.rawBodyOverride);
      } else if (surface === 'header') {
        const cleanHeaderVal = tpl.payload.replace(/[\r\n\u0000]+/g, ' ').slice(0, 1200);
        reqHeaders[config.headerTargetName] = cleanHeaderVal;
      }

      cases.push({
        id: `fc-${seq++}`,
        category: tpl.category,
        surface,
        label: tpl.label,
        payloadPreview: tpl.payload.length > 140 ? `${tpl.payload.slice(0, 137)}...` : tpl.payload,
        method: reqMethod,
        url: reqUrl,
        headers: reqHeaders,
        body: reqBody,
        rawBodyOverride: tpl.rawBodyOverride,
      });
    }
  }

  return {
    valid: true,
    normalizedTargetUrl: urlCheck.normalizedUrl,
    cases,
  };
}

export function evaluateFuzzResponse(params: {
  mutation: FuzzMutationCase;
  status: number;
  durationMs: number;
  sizeBytes: number;
  responseSnippet: string;
  error?: string;
}): Omit<FuzzCaseResult, 'timestamp'> {
  const { mutation, status, durationMs, sizeBytes, responseSnippet, error } = params;
  const findings: string[] = [];
  let severity: FuzzFindingSeverity = 'handled';

  if (error || status === 0) {
    severity = 'error';
    findings.push(`Transport / Timeout error: ${error || 'Connection dropped'}`);
  } else {
    if (status >= 500) {
      severity = 'anomaly';
      findings.push(`Unhandled HTTP ${status} server failure during "${mutation.label}" probe.`);
    }
    const leakMatch = responseSnippet.match(ERROR_LEAK_PATTERNS);
    if (leakMatch) {
      severity = 'anomaly';
      findings.push(`Response leaked runtime/SQL diagnostic signature ("${leakMatch[0]}").`);
    }
    if (
      mutation.category === 'malformed' &&
      mutation.surface === 'json-body' &&
      mutation.rawBodyOverride &&
      status >= 200 &&
      status < 300
    ) {
      if (severity === 'handled') severity = 'warning';
      findings.push('Endpoint returned 2xx success for deliberately malformed JSON syntax.');
    }
    if (durationMs >= 1200) {
      if (severity === 'handled') severity = 'warning';
      findings.push(`High response latency (${durationMs}ms) under malformed/boundary input.`);
    }
    if (findings.length === 0) {
      if (status >= 400 && status < 500) {
        findings.push(`Cleanly rejected probe with HTTP ${status}.`);
      } else {
        findings.push(`Handled safely (HTTP ${status}).`);
      }
    }
  }

  return {
    id: mutation.id,
    category: mutation.category,
    surface: mutation.surface,
    label: mutation.label,
    payloadPreview: mutation.payloadPreview,
    method: mutation.method,
    url: mutation.url,
    status,
    durationMs,
    sizeBytes,
    severity,
    findings,
    responseSnippet: responseSnippet.slice(0, 1000),
    error,
  };
}

export function summarizeFuzzResults(params: {
  id: string;
  targetName: string;
  targetUrl: string;
  method: string;
  status: 'running' | 'completed' | 'aborted';
  startedAt: string;
  endedAt?: string;
  plannedCases: number;
  results: FuzzCaseResult[];
}): FuzzRunSummary {
  const { id, targetName, targetUrl, method, status, startedAt, endedAt, plannedCases, results } = params;
  let anomalies = 0;
  let warnings = 0;
  let handled = 0;
  let errors = 0;
  let durationSum = 0;

  for (const r of results) {
    durationSum += r.durationMs;
    if (r.severity === 'anomaly') anomalies += 1;
    else if (r.severity === 'warning') warnings += 1;
    else if (r.severity === 'error') errors += 1;
    else handled += 1;
  }

  return {
    id,
    targetName,
    targetUrl,
    method,
    status,
    startedAt,
    endedAt,
    plannedCases,
    completedCases: results.length,
    anomalies,
    warnings,
    handled,
    errors,
    avgMs: results.length > 0 ? Math.round(durationSum / results.length) : 0,
    results: [...results].sort((a, b) => {
      const rank = { anomaly: 4, error: 3, warning: 2, handled: 1 };
      return rank[b.severity] - rank[a.severity];
    }),
  };
}

export function networkLogToFuzzTarget(entry: NetworkLogEntry): {
  targetName: string;
  method: string;
  targetUrl: string;
  headers: Record<string, string>;
  baseBody?: string;
  queryParamName: string;
  bodyFieldName: string;
} {
  let queryParamName = 'q';
  try {
    const u = new URL(entry.url);
    const firstKey = u.searchParams.keys().next();
    if (!firstKey.done && firstKey.value) {
      queryParamName = firstKey.value;
    }
  } catch {
    // fallback
  }

  let bodyFieldName = 'id';
  if (entry.requestBody) {
    try {
      const parsed = JSON.parse(entry.requestBody) as Record<string, unknown>;
      const firstBodyKey = Object.keys(parsed)[0];
      if (firstBodyKey) bodyFieldName = firstBodyKey;
    } catch {
      // fallback
    }
  }

  return {
    targetName: `${entry.method.toUpperCase()} ${entry.path || entry.url}`,
    method: entry.method.toUpperCase(),
    targetUrl: entry.url,
    headers: sanitizeReplayHeaders(entry.requestHeaders),
    baseBody: entry.requestBody,
    queryParamName,
    bodyFieldName,
  };
}

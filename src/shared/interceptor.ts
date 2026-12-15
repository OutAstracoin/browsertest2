import type { InterceptedRequest, InterceptorResolution, RequestInterceptorConfig } from './types';

export const INTERCEPT_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const EDITABLE_HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export const INTERCEPT_RESOURCE_TYPES = ['Document', 'XHR', 'Fetch', 'Script', 'Stylesheet', 'Image'] as const;
export const MAX_INTERCEPT_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

const HTTP_METHOD_TOKEN_RE = /^[A-Z][A-Z0-9-]{0,15}$/;
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function stripControlChars(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

export function utf8ToBase64(input: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(input, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function normalizeInterceptorConfig(raw: Partial<RequestInterceptorConfig> | null | undefined): RequestInterceptorConfig {
  const input = raw || {};
  const rawMethods = Array.isArray(input.methods) ? input.methods : [...INTERCEPT_METHODS];
  const seenMethods = new Set<string>();
  const methods: string[] = [];
  for (const item of rawMethods) {
    const normalized = String(item || '').trim().toUpperCase();
    if (HTTP_METHOD_TOKEN_RE.test(normalized) && !seenMethods.has(normalized)) {
      seenMethods.add(normalized);
      methods.push(normalized);
    }
  }

  const rawResourceTypes = Array.isArray(input.resourceTypes) ? input.resourceTypes : [];
  const seenTypes = new Set<string>();
  const resourceTypes: string[] = [];
  for (const rt of rawResourceTypes) {
    const cleaned = String(rt || '').trim();
    if (cleaned && !seenTypes.has(cleaned.toLowerCase())) {
      seenTypes.add(cleaned.toLowerCase());
      resourceTypes.push(cleaned);
    }
  }

  return {
    enabled: Boolean(input.enabled),
    urlPattern: typeof input.urlPattern === 'string' ? input.urlPattern.trim() : '',
    methods,
    ...(resourceTypes.length > 0 ? { resourceTypes } : {}),
  };
}

export function shouldInterceptRequest(
  rawUrl: string,
  method: string,
  config: RequestInterceptorConfig,
  resourceType?: string,
): boolean {
  if (!config.enabled) return false;
  if (!/^https?:\/\//i.test(rawUrl)) return false;

  const upperMethod = (method || 'GET').toUpperCase();
  if (config.methods && config.methods.length > 0) {
    const allowed = config.methods.map((m) => m.toUpperCase());
    if (!allowed.includes(upperMethod)) return false;
  }

  if (config.resourceTypes && config.resourceTypes.length > 0 && resourceType) {
    const allowedTypes = config.resourceTypes.map((rt) => rt.toLowerCase());
    if (!allowedTypes.includes(resourceType.toLowerCase())) return false;
  }

  const pattern = (config.urlPattern || '').trim().toLowerCase();
  if (!pattern) return true;

  const lowerUrl = rawUrl.toLowerCase();
  if (pattern.includes('*')) {
    // Collapse consecutive wildcards to prevent regex backtracking on malformed patterns
    const collapsed = pattern.replace(/\*+/g, '*');
    const escaped = collapsed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(escaped, 'i').test(lowerUrl);
  }
  return lowerUrl.includes(pattern);
}

export function sanitizeHeadersMap(headers: Record<string, string> | undefined): Record<string, string> {
  const sanitized: Record<string, string> = {};
  if (!headers || typeof headers !== 'object') return sanitized;
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = stripControlChars(String(rawKey));
    if (!key || !HEADER_NAME_RE.test(key)) continue;
    sanitized[key] = stripControlChars(String(rawVal ?? ''));
  }
  return sanitized;
}

export function formatHeadersMapToText(headers: Record<string, string>): string {
  return Object.entries(headers || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

export function parseHeadersTextToMap(rawText: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = stripControlChars(trimmed.slice(0, colonIdx));
    const val = stripControlChars(trimmed.slice(colonIdx + 1));
    if (key && HEADER_NAME_RE.test(key)) {
      result[key] = val;
    }
  }
  return result;
}

export function validateHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'Target URL cannot be empty.';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Target URL must use http:// or https://.';
    }
    return null;
  } catch {
    return 'Target URL must be a valid absolute http(s) URL.';
  }
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateInterceptorResolution(raw: Partial<InterceptorResolution> | null | undefined): ValidationResult<InterceptorResolution> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Resolution payload is required.' };
  }

  if (raw.action !== 'forward' && raw.action !== 'drop' && raw.action !== 'mock') {
    return { ok: false, error: 'Invalid interceptor resolution action.' };
  }

  if (raw.action === 'drop') {
    return { ok: true, value: { action: 'drop' } };
  }

  if (raw.action === 'mock') {
    const parsedStatus = raw.mockStatus === undefined ? 200 : Number(raw.mockStatus);
    if (!Number.isInteger(parsedStatus) || parsedStatus < 100 || parsedStatus > 599) {
      return { ok: false, error: 'Mock status code must be an integer between 100 and 599.' };
    }
    const mockBody = typeof raw.mockBody === 'string' ? raw.mockBody : '';
    if (mockBody.length > MAX_INTERCEPT_BODY_BYTES) {
      return { ok: false, error: 'Mock response body exceeds the 2 MB limit.' };
    }
    const mockHeaders = sanitizeHeadersMap(
      raw.mockHeaders && Object.keys(raw.mockHeaders).length > 0
        ? raw.mockHeaders
        : { 'Content-Type': 'application/json' },
    );
    if (Object.keys(mockHeaders).length === 0) {
      mockHeaders['Content-Type'] = 'application/json';
    }
    return {
      ok: true,
      value: {
        action: 'mock',
        mockStatus: parsedStatus,
        mockHeaders,
        mockBody,
      },
    };
  }

  // Forward action
  const normalized: InterceptorResolution = { action: 'forward' };
  if (raw.method !== undefined) {
    const upper = String(raw.method).trim().toUpperCase();
    if (!HTTP_METHOD_TOKEN_RE.test(upper)) {
      return { ok: false, error: 'HTTP method must be a valid token (e.g., GET, POST).' };
    }
    normalized.method = upper;
  }

  if (raw.url !== undefined) {
    const urlErr = validateHttpUrl(String(raw.url));
    if (urlErr) {
      return { ok: false, error: urlErr };
    }
    normalized.url = String(raw.url).trim();
  }

  if (raw.headers !== undefined) {
    normalized.headers = sanitizeHeadersMap(raw.headers);
  }

  if (raw.postData !== undefined) {
    const postData = String(raw.postData);
    if (postData.length > MAX_INTERCEPT_BODY_BYTES) {
      return { ok: false, error: 'Request body exceeds the 2 MB limit.' };
    }
    normalized.postData = postData;
  }

  return { ok: true, value: normalized };
}

export function headersMapToCdpEntries(headers: Record<string, string>): Array<{ name: string; value: string }> {
  return Object.entries(sanitizeHeadersMap(headers)).map(([name, value]) => ({ name, value }));
}

export function buildCdpContinueParams(
  item: InterceptedRequest,
  resolution: InterceptorResolution,
): Record<string, unknown> {
  const continueParams: Record<string, unknown> = { requestId: item.requestId };
  const finalMethod = (resolution.method || item.method || 'GET').toUpperCase();
  if (resolution.method && finalMethod !== item.method) {
    continueParams.method = finalMethod;
  }
  if (resolution.url && resolution.url !== item.url) {
    continueParams.url = resolution.url;
  }
  if (resolution.headers) {
    continueParams.headers = headersMapToCdpEntries(resolution.headers);
  }
  if (resolution.postData !== undefined && finalMethod !== 'GET' && finalMethod !== 'HEAD') {
    continueParams.postData = utf8ToBase64(resolution.postData);
  }
  return continueParams;
}

export function buildCdpFulfillParams(
  requestId: string,
  resolution: InterceptorResolution,
): Record<string, unknown> {
  const headersMap =
    resolution.mockHeaders && Object.keys(resolution.mockHeaders).length > 0
      ? resolution.mockHeaders
      : { 'Content-Type': 'application/json' };
  return {
    requestId,
    responseCode: Number(resolution.mockStatus) || 200,
    responseHeaders: headersMapToCdpEntries(headersMap),
    body: utf8ToBase64(resolution.mockBody || ''),
  };
}

export function hasInterceptEdits(
  item: InterceptedRequest,
  draft: { method: string; url: string; headersText: string; body: string },
): boolean {
  if (draft.method.toUpperCase() !== item.method.toUpperCase()) return true;
  if (draft.url.trim() !== item.url.trim()) return true;
  if (draft.body !== (item.postData || '')) return true;
  if (draft.headersText.trim() !== formatHeadersMapToText(item.headers).trim()) return true;
  return false;
}

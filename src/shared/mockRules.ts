import type { MockMatchType, MockRule } from './types';

export const MAX_MOCK_DELAY_MS = 10_000;
const MAX_REGEX_PATTERN_LENGTH = 240;

const HTTP_STATUS_TEXTS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  204: 'No Content',
  301: 'Moved Permanently',
  302: 'Found',
  304: 'Not Modified',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

export function getStatusTextForCode(code: number): string {
  return HTTP_STATUS_TEXTS[code] || 'Mock Response';
}

export function clampMockStatusCode(statusCode: unknown): number {
  const num = Math.floor(Number(statusCode));
  if (!Number.isFinite(num) || num < 100 || num > 599) return 200;
  return num;
}

export function clampMockDelayMs(delayMs: unknown): number {
  const num = Math.floor(Number(delayMs));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(MAX_MOCK_DELAY_MS, num);
}

export function validateMockRulePattern(
  matchType: MockMatchType,
  pattern: string,
): { valid: boolean; error?: string } {
  const clean = (pattern || '').trim();
  if (!clean) {
    return { valid: false, error: 'URL pattern cannot be empty.' };
  }
  if (matchType === 'regex') {
    if (clean.length > MAX_REGEX_PATTERN_LENGTH) {
      return {
        valid: false,
        error: `Regex pattern exceeds ${MAX_REGEX_PATTERN_LENGTH} character safety limit.`,
      };
    }
    try {
      new RegExp(clean, 'i');
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? `Invalid regex: ${err.message}` : 'Invalid regular expression.',
      };
    }
  }
  return { valid: true };
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const converted = escaped.replace(/\*/g, '.*').replace(/\?/g, '.');
  if (/^https?:\/\//i.test(pattern)) {
    return new RegExp(`^${converted}$`, 'i');
  }
  return new RegExp(converted, 'i');
}

export function matchesMockUrl(url: string, matchType: MockMatchType, pattern: string): boolean {
  const cleanPattern = (pattern || '').trim();
  if (!cleanPattern || !url) return false;

  if (matchType === 'contains') {
    return url.toLowerCase().includes(cleanPattern.toLowerCase());
  }

  if (matchType === 'wildcard') {
    try {
      return wildcardToRegex(cleanPattern).test(url);
    } catch {
      return false;
    }
  }

  if (matchType === 'regex') {
    if (cleanPattern.length > MAX_REGEX_PATTERN_LENGTH) return false;
    try {
      return new RegExp(cleanPattern, 'i').test(url);
    } catch {
      return false;
    }
  }

  return false;
}

export function matchMockRule(
  url: string,
  method: string,
  rules: MockRule[],
): MockRule | null {
  if (!Array.isArray(rules) || rules.length === 0) return null;
  const upperMethod = (method || 'GET').toUpperCase();

  for (const rule of rules) {
    if (!rule?.enabled) continue;
    const ruleMethod = (rule.method || 'ALL').toUpperCase();
    if (ruleMethod !== 'ALL' && ruleMethod !== upperMethod) continue;
    if (matchesMockUrl(url, rule.matchType || 'contains', rule.urlPattern)) {
      return rule;
    }
  }
  return null;
}

export function parseMockHeadersText(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = (raw || '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    if (idx <= 0) continue;
    const name = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (name) {
      out[name] = value;
    }
  }
  return out;
}

export function formatMockHeadersText(headers: Record<string, string> | undefined): string {
  if (!headers) return '';
  return Object.entries(headers)
    .filter(([k]) => k.trim().length > 0)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

export function normalizeMockResponseHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  let hasContentType = false;
  if (headers) {
    for (const [k, v] of Object.entries(headers)) {
      const cleanKey = k.trim();
      if (!cleanKey) continue;
      if (cleanKey.toLowerCase() === 'content-type') hasContentType = true;
      out[cleanKey] = String(v ?? '');
    }
  }
  if (!hasContentType) {
    out['Content-Type'] = 'application/json; charset=utf-8';
  }
  out['X-Prism-Mocked'] = 'true';
  return out;
}

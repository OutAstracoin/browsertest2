import type { MatchReplaceRule, MatchReplaceTarget } from './types';

export const MATCH_REPLACE_TARGETS: Array<{ value: MatchReplaceTarget; label: string; group: 'request' | 'response' }> = [
  { value: 'request-header', label: 'Request Header', group: 'request' },
  { value: 'request-body', label: 'Request Body', group: 'request' },
  { value: 'request-url', label: 'Request URL', group: 'request' },
  { value: 'response-header', label: 'Response Header', group: 'response' },
  { value: 'response-body', label: 'Response Body', group: 'response' },
];

export interface MatchReplaceValidationResult {
  valid: boolean;
  error?: string;
}

const MAX_PATTERN_LENGTH = 300;
const MAX_REPLACE_LENGTH = 8000;
const MAX_BODY_REWRITE_BYTES = 1024 * 1024; // 1MB safeguard for regex replacement

export function validateMatchReplaceRule(rule: Partial<MatchReplaceRule>): MatchReplaceValidationResult {
  const name = (rule.name || '').trim();
  if (!name) {
    return { valid: false, error: 'Rule name is required.' };
  }
  const match = typeof rule.match === 'string' ? rule.match : '';
  const replace = typeof rule.replace === 'string' ? rule.replace : '';

  if (!match && rule.target !== 'request-header' && rule.target !== 'response-header') {
    return { valid: false, error: 'Match pattern cannot be empty.' };
  }
  if (!match && !replace) {
    return { valid: false, error: 'Provide either a match pattern or a header value to insert.' };
  }
  if (match.length > MAX_PATTERN_LENGTH) {
    return { valid: false, error: `Match pattern exceeds ${MAX_PATTERN_LENGTH} characters.` };
  }
  if (replace.length > MAX_REPLACE_LENGTH) {
    return { valid: false, error: `Replacement exceeds ${MAX_REPLACE_LENGTH} characters.` };
  }
  if ((rule.target === 'request-header' || rule.target === 'response-header') && /[\r\n]/.test(replace)) {
    return { valid: false, error: 'Header replacements must not contain CR/LF line breaks.' };
  }
  if (rule.isRegex && match) {
    try {
      // eslint-disable-next-line no-new
      new RegExp(match, rule.caseSensitive ? 'g' : 'gi');
    } catch (err) {
      return {
        valid: false,
        error: `Invalid regex pattern: ${err instanceof Error ? err.message : 'syntax error'}`,
      };
    }
  }
  return { valid: true };
}

export function sanitizeMatchReplaceRules(raw: unknown): MatchReplaceRule[] {
  if (!Array.isArray(raw)) return [];
  const validTargets = new Set<MatchReplaceTarget>(MATCH_REPLACE_TARGETS.map((t) => t.value));
  const out: MatchReplaceRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<MatchReplaceRule>;
    const target = validTargets.has(r.target as MatchReplaceTarget)
      ? (r.target as MatchReplaceTarget)
      : 'response-body';
    const candidate: MatchReplaceRule = {
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `mr-${Date.now()}-${out.length}`,
      name: typeof r.name === 'string' ? r.name.trim() : '',
      enabled: r.enabled !== false,
      target,
      urlPattern: typeof r.urlPattern === 'string' ? r.urlPattern.trim() : '',
      match: typeof r.match === 'string' ? r.match : '',
      replace: typeof r.replace === 'string' ? r.replace : '',
      isRegex: Boolean(r.isRegex),
      caseSensitive: Boolean(r.caseSensitive),
      comment: typeof r.comment === 'string' && r.comment.trim() ? r.comment.trim().slice(0, 200) : undefined,
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
    };
    if (validateMatchReplaceRule(candidate).valid) {
      out.push(candidate);
    }
  }
  return out;
}

export function matchesRuleUrlScope(url: string, urlPattern?: string): boolean {
  const pat = (urlPattern || '').trim().toLowerCase();
  if (!pat || pat === '*' || pat === '<all_urls>') return true;
  const lowerUrl = (url || '').toLowerCase();
  if (pat.includes('*')) {
    const escaped = pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    try {
      return new RegExp(escaped, 'i').test(lowerUrl);
    } catch {
      return false;
    }
  }
  return lowerUrl.includes(pat);
}

function replaceTextValue(
  input: string,
  rule: Pick<MatchReplaceRule, 'match' | 'replace' | 'isRegex' | 'caseSensitive'>,
): { value: string; changed: boolean } {
  if (!rule.match) return { value: input, changed: false };
  if (input.length > MAX_BODY_REWRITE_BYTES) {
    return { value: input, changed: false };
  }

  if (rule.isRegex) {
    try {
      const re = new RegExp(rule.match, rule.caseSensitive ? 'g' : 'gi');
      const next = input.replace(re, rule.replace);
      return { value: next, changed: next !== input };
    } catch {
      return { value: input, changed: false };
    }
  }

  if (rule.caseSensitive) {
    if (!input.includes(rule.match)) return { value: input, changed: false };
    const next = input.split(rule.match).join(rule.replace);
    return { value: next, changed: next !== input };
  }

  const escaped = rule.match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, 'gi');
  const next = input.replace(re, () => rule.replace);
  return { value: next, changed: next !== input };
}

function applyHeaderMatchReplace(
  headers: Record<string, string>,
  rule: MatchReplaceRule,
): { headers: Record<string, string>; changed: boolean } {
  const out: Record<string, string> = { ...headers };
  let changed = false;

  // Blank match with "Name: Value" in replace appends/sets the header directly (Burp convention).
  if (!rule.match.trim() && rule.replace.includes(':')) {
    const colonIdx = rule.replace.indexOf(':');
    const hdrName = rule.replace.slice(0, colonIdx).trim();
    const hdrValue = rule.replace.slice(colonIdx + 1).trim();
    if (hdrName && !/[\r\n\s]/.test(hdrName) && !/[\r\n]/.test(hdrValue)) {
      const existingKey = Object.keys(out).find((k) => k.toLowerCase() === hdrName.toLowerCase());
      if (existingKey && existingKey !== hdrName) delete out[existingKey];
      out[hdrName] = hdrValue;
      return { headers: out, changed: true };
    }
    return { headers: out, changed: false };
  }

  const nextOut: Record<string, string> = {};
  for (const [key, val] of Object.entries(out)) {
    const line = `${key}: ${val}`;
    const lineRes = replaceTextValue(line, rule);
    if (lineRes.changed) {
      changed = true;
      const trimmedLine = lineRes.value.trim();
      if (!trimmedLine) {
        // Removing a header by replacing with empty string
        continue;
      }
      const colonIdx = trimmedLine.indexOf(':');
      if (colonIdx > 0) {
        const newKey = trimmedLine.slice(0, colonIdx).trim();
        const newVal = trimmedLine.slice(colonIdx + 1).trim();
        if (newKey && !/[\r\n]/.test(newKey) && !/[\r\n]/.test(newVal)) {
          nextOut[newKey] = newVal;
        }
      } else {
        nextOut[key] = trimmedLine;
      }
    } else {
      nextOut[key] = val;
    }
  }

  return { headers: nextOut, changed };
}

export interface RequestMatchReplaceInput {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface RequestMatchReplaceResult {
  url: string;
  headers: Record<string, string>;
  body: string;
  appliedRules: string[];
  modified: boolean;
}

export function applyRequestMatchReplace(
  input: RequestMatchReplaceInput,
  rules: MatchReplaceRule[],
): RequestMatchReplaceResult {
  let url = input.url;
  let headers: Record<string, string> = { ...input.headers };
  let body = input.body;
  const appliedRules: string[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!matchesRuleUrlScope(url, rule.urlPattern)) continue;

    if (rule.target === 'request-url') {
      const res = replaceTextValue(url, rule);
      if (res.changed && /^https?:\/\//i.test(res.value)) {
        url = res.value;
        appliedRules.push(rule.name);
      }
    } else if (rule.target === 'request-header') {
      const res = applyHeaderMatchReplace(headers, rule);
      if (res.changed) {
        headers = res.headers;
        appliedRules.push(rule.name);
      }
    } else if (rule.target === 'request-body' && body) {
      const res = replaceTextValue(body, rule);
      if (res.changed) {
        body = res.value;
        appliedRules.push(rule.name);
      }
    }
  }

  if (body !== input.body) {
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'content-length') {
        delete headers[key];
      }
    }
  }

  return {
    url,
    headers,
    body,
    appliedRules,
    modified: appliedRules.length > 0,
  };
}

export interface ResponseMatchReplaceInput {
  url: string;
  headers: Record<string, string>;
  body: string;
  isTextBody?: boolean;
}

export interface ResponseMatchReplaceResult {
  headers: Record<string, string>;
  body: string;
  appliedRules: string[];
  modified: boolean;
}

export function applyResponseMatchReplace(
  input: ResponseMatchReplaceInput,
  rules: MatchReplaceRule[],
): ResponseMatchReplaceResult {
  let headers: Record<string, string> = { ...input.headers };
  let body = input.body;
  const isTextBody = input.isTextBody !== false;
  const appliedRules: string[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!matchesRuleUrlScope(input.url, rule.urlPattern)) continue;

    if (rule.target === 'response-header') {
      const res = applyHeaderMatchReplace(headers, rule);
      if (res.changed) {
        headers = res.headers;
        appliedRules.push(rule.name);
      }
    } else if (rule.target === 'response-body' && isTextBody && body) {
      const res = replaceTextValue(body, rule);
      if (res.changed) {
        body = res.value;
        appliedRules.push(rule.name);
      }
    }
  }

  if (body !== input.body) {
    for (const key of Object.keys(headers)) {
      const lower = key.toLowerCase();
      if (lower === 'content-length' || lower === 'content-encoding' || lower === 'transfer-encoding') {
        delete headers[key];
      }
    }
  }

  return {
    headers,
    body,
    appliedRules,
    modified: appliedRules.length > 0,
  };
}

export const MATCH_REPLACE_PRESETS: Array<Omit<MatchReplaceRule, 'id' | 'updatedAt'>> = [
  {
    name: 'Inject QA Trace Header',
    enabled: true,
    target: 'request-header',
    urlPattern: '/sandbox/',
    match: '',
    replace: 'X-QA-Rewrite-Trace: prismqa-active',
    isRegex: false,
    caseSensitive: false,
    comment: 'Adds a custom trace header to all sandbox requests.',
  },
  {
    name: 'Rewrite Sandbox Banner Label',
    enabled: true,
    target: 'response-body',
    urlPattern: '/sandbox/shop',
    match: 'PrismQA Demo Storefront',
    replace: 'PrismQA Demo Storefront [REWRITTEN]',
    isRegex: false,
    caseSensitive: false,
    comment: 'Replaces storefront headline text in HTML responses on the fly.',
  },
  {
    name: 'Mask Server Header Fingerprint',
    enabled: true,
    target: 'response-header',
    urlPattern: '*',
    match: '^x-powered-by:.*$',
    replace: 'x-powered-by: redacted-by-prismqa',
    isRegex: true,
    caseSensitive: false,
    comment: 'Rewrites x-powered-by response headers using regex matching.',
  },
];

import type { ProxyHeaderRule, ProxyHeaderScope } from './types';

// RFC 7230 tchar token syntax for HTTP header names
const HEADER_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,128}$/;

// Hop-by-hop and framing headers disallowed to prevent HTTP request smuggling or broken proxy tunnels
export const FORBIDDEN_PROXY_HEADER_NAMES = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authorization',
  'te',
  'trailer',
  'upgrade',
]);

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
  'x-csrf-token',
]);

const DOMAIN_TOKEN_REGEX = /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/i;
const IPV4_TOKEN_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?$/;

export function isSensitiveHeaderName(name: string): boolean {
  const lower = (name || '').trim().toLowerCase();
  return SENSITIVE_HEADER_NAMES.has(lower) || lower.includes('secret') || lower.includes('token') || lower.includes('apikey');
}

export function maskHeaderValue(value: string): string {
  const str = String(value ?? '');
  if (!str) return '';
  if (str.length <= 6) return '••••••';
  return `${str.slice(0, 3)}••••••${str.slice(-2)}`;
}

/**
 * Normalizes a single domain token: strips accidental protocol, path, query, or whitespace.
 */
export function normalizeDomainToken(raw: string): string {
  let token = (raw || '').trim().toLowerCase();
  if (!token) return '';
  if (token === '*') return '*';
  // Strip accidental http:// or https:// prefix and trailing path
  token = token.replace(/^https?:\/\//i, '');
  const slashIdx = token.search(/[/?#]/);
  if (slashIdx >= 0) {
    token = token.slice(0, slashIdx);
  }
  // Remove leading/trailing dots unless it's a wildcard "*.domain"
  if (token.startsWith('*.')) {
    token = `*.${token.slice(2).replace(/^\.+|\.+$/g, '')}`;
  } else {
    token = token.replace(/^\.+|\.+$/g, '');
  }
  return token;
}

export function parseDomainPatterns(raw: string): string[] {
  return (raw || '')
    .split(/[\s,;]+/)
    .map((part) => normalizeDomainToken(part))
    .filter(Boolean);
}

export function injectedHeaderError(rawName: unknown, value: unknown): string | undefined {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name) return 'Header name is required.';
  if (!HEADER_NAME_REGEX.test(name)) {
    return 'Header name must use valid HTTP token characters without spaces or colons.';
  }
  if (FORBIDDEN_PROXY_HEADER_NAMES.has(name.toLowerCase())) {
    return `Header "${name}" is reserved for the HTTP transport and cannot be injected.`;
  }
  if (typeof value !== 'string' || /[^\t\x20-\x7e\x80-\xff]/.test(value)) {
    return 'Header value must be text without newlines, control characters or unsupported HTTP characters.';
  }
  return undefined;
}

export function validateProxyHeaderRule(input: {
  name?: string;
  value?: string;
  scope?: ProxyHeaderScope;
  domainPattern?: string;
}): { valid: boolean; error?: string; normalizedDomainPattern: string } {
  const value = input.value ?? '';
  const error = injectedHeaderError(input.name, value);
  if (error) return { valid: false, error, normalizedDomainPattern: '' };
  if (value.length > 4096) {
    return {
      valid: false,
      error: 'Header value exceeds maximum length of 4096 characters.',
      normalizedDomainPattern: '',
    };
  }

  const scope: ProxyHeaderScope = input.scope === 'domain' ? 'domain' : 'all';
  if (scope === 'all') {
    return { valid: true, normalizedDomainPattern: '' };
  }

  const tokens = parseDomainPatterns(typeof input.domainPattern === 'string' ? input.domainPattern : '');
  if (tokens.length === 0) {
    return {
      valid: false,
      error: 'Enter at least one domain pattern (e.g. api.example.com, *.example.com, or 127.0.0.1).',
      normalizedDomainPattern: '',
    };
  }

  for (const token of tokens) {
    if (token === '*') continue;
    if (token === 'localhost' || /^localhost:\d{1,5}$/.test(token)) continue;
    if (IPV4_TOKEN_REGEX.test(token)) continue;
    if (!DOMAIN_TOKEN_REGEX.test(token)) {
      return {
        valid: false,
        error: `Invalid domain pattern "${token}". Use formats like example.com, *.example.com, or 127.0.0.1:3000.`,
        normalizedDomainPattern: '',
      };
    }
  }

  return { valid: true, normalizedDomainPattern: Array.from(new Set(tokens)).join(', ') };
}

export function sanitizeProxyHeaderRules(raw: unknown): ProxyHeaderRule[] {
  if (!Array.isArray(raw)) return [];
  const out: ProxyHeaderRule[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<ProxyHeaderRule>;
    const scope: ProxyHeaderScope = r.scope === 'domain' ? 'domain' : 'all';
    const validation = validateProxyHeaderRule({
      name: r.name,
      value: r.value,
      scope,
      domainPattern: r.domainPattern,
    });
    if (!validation.valid) continue;
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `phdr-${out.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({
      id,
      name: (r.name || '').trim(),
      value: typeof r.value === 'string' ? r.value : '',
      scope,
      domainPattern: scope === 'domain' ? validation.normalizedDomainPattern : '',
      enabled: r.enabled !== false,
      overwrite: r.overwrite !== false,
      note: typeof r.note === 'string' && r.note.trim() ? r.note.trim().slice(0, 160) : undefined,
      updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

/**
 * Evaluates whether a target request URL matches a ProxyHeaderRule's scope & domainPattern.
 */
export function matchesProxyHeaderRule(targetUrl: string, rule: ProxyHeaderRule): boolean {
  if (!rule.enabled) return false;
  if (rule.scope === 'all') return true;

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  const hostWithPort = parsed.host.toLowerCase();
  const patterns = parseDomainPatterns(rule.domainPattern);

  for (const pattern of patterns) {
    if (pattern === '*') return true;
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(2);
      if (!suffix) continue;
      // Match subdomain with or without explicit port
      const [suffixHost, suffixPort] = suffix.split(':');
      if (suffixPort && parsed.port !== suffixPort) continue;
      if (hostname.endsWith(`.${suffixHost}`) && hostname.length > suffixHost.length + 1) {
        return true;
      }
      continue;
    }
    if (pattern.includes(':')) {
      if (hostWithPort === pattern) return true;
    } else if (hostname === pattern) {
      return true;
    }
  }
  return false;
}

/**
 * Applies enabled persistent proxy header rules to an outgoing request header map.
 * Global ('all') rules apply first, followed by domain-specific ('domain') rules so
 * domain overrides win over global defaults.
 */
export function applyProxyHeaderRules(
  targetUrl: string,
  baseHeaders: Record<string, string>,
  rules: ProxyHeaderRule[],
): {
  headers: Record<string, string>;
  matchedRules: ProxyHeaderRule[];
} {
  if (!rules || rules.length === 0) {
    return { headers: { ...baseHeaders }, matchedRules: [] };
  }

  const ordered = [
    ...rules.filter((r) => r.enabled && r.scope === 'all'),
    ...rules.filter((r) => r.enabled && r.scope === 'domain'),
  ];

  const headers: Record<string, string> = { ...baseHeaders };
  const matchedRules: ProxyHeaderRule[] = [];

  for (const rule of ordered) {
    const check = validateProxyHeaderRule(rule);
    if (!check.valid) continue;
    if (!matchesProxyHeaderRule(targetUrl, rule)) continue;

    const targetLower = rule.name.toLowerCase();
    const existingKeys = Object.keys(headers).filter((k) => k.toLowerCase() === targetLower);

    if (existingKeys.length > 0 && rule.overwrite === false) {
      continue;
    }

    for (const k of existingKeys) {
      delete headers[k];
    }
    headers[rule.name] = rule.value;
    matchedRules.push(rule);
  }

  return { headers, matchedRules };
}

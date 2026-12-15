import { maskOAuthToken } from './oauth';
import type { CookieItem, NetworkLogEntry, OAuthTokenEntry } from './types';

export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type SecurityCategory = 'owasp-top10' | 'cors-headers' | 'jwt-weakness' | 'cookies-storage';

export interface SecurityFinding {
  id: string;
  ruleId: string;
  title: string;
  severity: SecuritySeverity;
  category: SecurityCategory;
  owaspRef: string;
  endpoint: string;
  sourceType: 'network' | 'cookie' | 'oauth-token';
  sourceId?: string;
  description: string;
  evidence: string;
  remediation: string;
  occurrences: number;
}

export interface SecurityScanSummary {
  totalFindings: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  corsHeaderCount: number;
  jwtWeaknessCount: number;
  owaspCount: number;
  cookieCount: number;
  endpointsScanned: number;
  cookiesScanned: number;
  tokensScanned: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
}

export interface SecurityScanReport {
  scannedAt: string;
  findings: SecurityFinding[];
  summary: SecurityScanSummary;
}

const SEVERITY_WEIGHT: Record<SecuritySeverity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'jwt',
  'access_token',
  'id_token',
  'refresh_token',
  'api_key',
  'apikey',
  'secret',
  'password',
  'passwd',
  'auth',
  'authorization',
  'session_id',
  'sessionid',
  'key',
]);

const SENSITIVE_JWT_CLAIMS = new Set([
  'password',
  'passwd',
  'secret',
  'private_key',
  'privatekey',
  'api_key',
  'apikey',
  'ssn',
  'credit_card',
  'creditcard',
  'pin',
]);

const STACK_TRACE_REGEX =
  /(SQLSTATE\[|SyntaxError:|ReferenceError:|TypeError:|Traceback \(most recent call last\)|at Object\.|Exception in thread|PDOException|ORA-\d{5}|pg_query\(\)|mysql_fetch)/i;

const JWT_TOKEN_REGEX = /\beyJ[A-Za-z0-9_-]{3,}\.eyJ[A-Za-z0-9_-]{3,}(?:\.[A-Za-z0-9_-]*)?\b/g;

function decodeBase64Url(segment: string): string {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export interface ParsedJwtStructure {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  hasSignature: boolean;
  maskedPreview: string;
}

export function tryParseJwtForAudit(rawToken: string): ParsedJwtStructure | null {
  const clean = (rawToken || '').trim().replace(/^Bearer\s+/i, '');
  const parts = clean.split('.');
  if (parts.length < 2 || parts.length > 3 || !parts[0] || !parts[1]) {
    return null;
  }
  try {
    const header = JSON.parse(decodeBase64Url(parts[0])) as Record<string, unknown>;
    const payload = JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
    if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') {
      return null;
    }
    const hasSignature = parts.length === 3 && parts[2].trim().length > 0;
    return {
      header,
      payload,
      hasSignature,
      maskedPreview: `${parts[0].slice(0, 8)}...${maskOAuthToken(clean)}`,
    };
  } catch {
    return null;
  }
}

export function isLoopbackHost(hostOrUrl: string): boolean {
  const lower = (hostOrUrl || '').trim().toLowerCase();
  if (!lower) return false;
  let host = lower;
  try {
    if (lower.includes('://')) {
      host = new URL(lower).hostname.toLowerCase();
    } else {
      host = lower.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    }
  } catch {
    host = lower.replace(/:\d+$/, '');
  }
  return (
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.localhost')
  );
}

function normalizeHeadersLower(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [k, v] of Object.entries(headers)) {
    out[k.toLowerCase()] = String(v ?? '');
  }
  return out;
}

function isSensitiveApiPath(urlOrPath: string): boolean {
  return /(\/api\/|\/auth|\/login|\/oauth|\/graphql|\/token|\/admin|\/account|\/user|\/session)/i.test(
    urlOrPath,
  );
}

function endpointLabel(entry: NetworkLogEntry): string {
  try {
    const parsed = new URL(entry.url);
    return `${entry.method.toUpperCase()} ${parsed.origin}${parsed.pathname}`;
  } catch {
    return `${entry.method.toUpperCase()} ${entry.host || ''}${entry.path || entry.url}`;
  }
}

function parseSetCookieAttributes(headerVal: string): {
  name: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: string;
} {
  const segments = headerVal.split(';').map((s) => s.trim());
  const first = segments[0] || '';
  const eqIdx = first.indexOf('=');
  const name = (eqIdx > 0 ? first.slice(0, eqIdx) : first).trim() || 'cookie';
  let httpOnly = false;
  let secure = false;
  let sameSite: string | undefined;

  for (const seg of segments.slice(1)) {
    const lower = seg.toLowerCase();
    if (lower === 'httponly') httpOnly = true;
    else if (lower === 'secure') secure = true;
    else if (lower.startsWith('samesite=')) {
      sameSite = seg.slice('samesite='.length).trim();
    }
  }
  return { name, httpOnly, secure, sameSite };
}

function isAuthCookieName(name: string): boolean {
  return /(session|sess|auth|token|jwt|sid|refresh|bearer|id_token|access_token)/i.test(name);
}

function collectJwtFindings(
  parsed: ParsedJwtStructure,
  sourceLabel: string,
  sourceType: 'network' | 'cookie' | 'oauth-token',
  sourceId: string | undefined,
  nowMs: number,
  addFinding: (f: Omit<SecurityFinding, 'id' | 'occurrences'>) => void,
): void {
  const algRaw = typeof parsed.header.alg === 'string' ? parsed.header.alg.trim() : '';
  const algLower = algRaw.toLowerCase();

  if (!algRaw || algLower === 'none' || !parsed.hasSignature) {
    addFinding({
      ruleId: 'JWT-ALG-NONE',
      title: 'Unsigned or "alg: none" JWT Token Detected',
      severity: 'critical',
      category: 'jwt-weakness',
      owaspRef: 'API2:2023 Broken Authentication',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'A JWT uses alg="none" or omits a cryptographic signature segment, allowing arbitrary token forgery if verification is lax.',
      evidence: `Header: ${JSON.stringify(parsed.header)} · Token: ${parsed.maskedPreview}`,
      remediation:
        'Enforce strong asymmetric verification (RS256/EdDSA) on the server, explicitly reject alg="none", and configure an algorithm allowlist.',
    });
  }

  const exp = typeof parsed.payload.exp === 'number' && Number.isFinite(parsed.payload.exp) ? parsed.payload.exp : null;
  const iat = typeof parsed.payload.iat === 'number' && Number.isFinite(parsed.payload.iat) ? parsed.payload.iat : null;

  if (exp === null) {
    addFinding({
      ruleId: 'JWT-NO-EXP',
      title: 'JWT Missing Expiration ("exp") Claim',
      severity: 'high',
      category: 'jwt-weakness',
      owaspRef: 'API2:2023 Broken Authentication',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'The JWT payload lacks an "exp" timestamp claim, meaning leaked tokens remain valid indefinitely unless explicitly revoked.',
      evidence: `Claims keys: [${Object.keys(parsed.payload).join(', ')}] · Token: ${parsed.maskedPreview}`,
      remediation:
        'Always sign access tokens with a short-lived "exp" claim (e.g., 5–15 minutes) and rotate refresh tokens securely.',
    });
  } else {
    const expMs = exp * 1000;
    if (expMs <= nowMs) {
      addFinding({
        ruleId: 'JWT-EXPIRED',
        title: 'Expired JWT Token Observed',
        severity: 'medium',
        category: 'jwt-weakness',
        owaspRef: 'A07:2021 Identification & Auth Failures',
        endpoint: sourceLabel,
        sourceType,
        sourceId,
        description:
          'An expired JWT is actively stored or circulating in test requests/responses.',
        evidence: `Expired at ${new Date(expMs).toISOString()} · Token: ${parsed.maskedPreview}`,
        remediation:
          'Rotate or refresh the expired bearer token and confirm protected APIs reject expired signatures with HTTP 401.',
      });
    } else {
      const ttlSec = iat !== null ? exp - iat : exp - nowMs / 1000;
      if (ttlSec > 30 * 24 * 3600) {
        addFinding({
          ruleId: 'JWT-LONG-TTL',
          title: 'Excessive JWT Token Lifetime (> 30 Days)',
          severity: 'low',
          category: 'jwt-weakness',
          owaspRef: 'API2:2023 Broken Authentication',
          endpoint: sourceLabel,
          sourceType,
          sourceId,
          description:
            'The JWT expiration window exceeds 30 days, widening the blast radius if a client token is compromised.',
          evidence: `TTL approx. ${Math.round(ttlSec / 86400)} day(s) · Token: ${parsed.maskedPreview}`,
          remediation:
            'Reduce access token TTL to <= 1 hour and rely on revocable refresh flows for persistent sessions.',
        });
      }
    }
  }

  if (/^HS(256|384|512)$/i.test(algRaw) && !parsed.header.kid) {
    addFinding({
      ruleId: 'JWT-SYMMETRIC-NO-KID',
      title: `Symmetric JWT (${algRaw}) Without Key ID ("kid")`,
      severity: 'low',
      category: 'jwt-weakness',
      owaspRef: 'A02:2021 Cryptographic Failures',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'Token uses symmetric HMAC signing without a "kid" header parameter, complicating zero-downtime key rotation and increasing brute-force risk if weak secrets are used.',
      evidence: `alg=${algRaw}, kid=<missing> · Token: ${parsed.maskedPreview}`,
      remediation:
        'Prefer asymmetric RS256/ES256 with JWKS discovery or enforce a high-entropy 256+ bit HMAC secret alongside explicit "kid" rotation.',
    });
  }

  const exposedKeys = Object.keys(parsed.payload).filter((k) => SENSITIVE_JWT_CLAIMS.has(k.toLowerCase()));
  if (exposedKeys.length > 0) {
    addFinding({
      ruleId: 'JWT-SENSITIVE-CLAIMS',
      title: 'Sensitive Claims Stored Inside Unencrypted JWT Payload',
      severity: 'high',
      category: 'jwt-weakness',
      owaspRef: 'A02:2021 Cryptographic Failures',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'Standard JWS JWT payloads are Base64URL-encoded—not encrypted—and anyone holding the token can decode these sensitive fields.',
      evidence: `Exposed claim keys: ${exposedKeys.join(', ')} · Token: ${parsed.maskedPreview}`,
      remediation:
        'Remove secrets, passwords, or PII from JWT claims; keep only opaque subject identifiers or switch to JWE encryption.',
    });
  }
}

export interface RunSecurityScanInput {
  networkLogs: NetworkLogEntry[];
  cookies?: CookieItem[];
  oauthTokens?: OAuthTokenEntry[];
  nowMs?: number;
}

export function runSecurityVulnerabilityScan(input: RunSecurityScanInput): SecurityScanReport {
  const nowMs = input.nowMs ?? Date.now();
  const cookies = input.cookies || [];
  const oauthTokens = input.oauthTokens || [];
  const findingsMap = new Map<string, SecurityFinding>();

  const addFinding = (raw: Omit<SecurityFinding, 'id' | 'occurrences'>) => {
    const key = `${raw.ruleId}::${raw.endpoint}`;
    const existing = findingsMap.get(key);
    if (existing) {
      existing.occurrences += 1;
      return;
    }
    findingsMap.set(key, {
      ...raw,
      id: `sec-${findingsMap.size + 1}-${raw.ruleId.toLowerCase()}`,
      occurrences: 1,
    });
  };

  let endpointsScanned = 0;

  for (const entry of input.networkLogs || []) {
    if (entry.method.toUpperCase() === 'CONNECT' || entry.blocked) continue;
    endpointsScanned += 1;
    const ep = endpointLabel(entry);
    const lowerUrl = (entry.url || '').toLowerCase();
    const resHeaders = normalizeHeadersLower(entry.responseHeaders);
    const reqHeaders = normalizeHeadersLower(entry.requestHeaders);
    const contentType = resHeaders['content-type'] || '';
    const isHtml = contentType.includes('text/html') || entry.type === 'document';
    const isJson = contentType.includes('application/json') || entry.type === 'xhr';
    const isApi = isSensitiveApiPath(entry.url) || isJson;
    const isHttps = lowerUrl.startsWith('https://');
    const isLoopback = isLoopbackHost(entry.host || entry.url);

    // 1. Plaintext HTTP over non-loopback
    if (lowerUrl.startsWith('http://') && !isLoopback) {
      addFinding({
        ruleId: 'SEC-HTTP-01',
        title: 'Unencrypted HTTP Transport Over Non-Loopback Host',
        severity: 'high',
        category: 'owasp-top10',
        owaspRef: 'A02:2021 Cryptographic Failures',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'Sensitive traffic and headers are transmitted in plaintext over HTTP outside loopback.',
        evidence: `URL scheme http:// on host ${entry.host || 'external'} (status ${entry.status})`,
        remediation: 'Enforce HTTPS with TLS 1.2+/1.3 and HTTP -> HTTPS permanent redirects.',
      });
    }

    // 2. Sensitive parameters or JWTs in URL query string
    try {
      const parsed = new URL(entry.url);
      const flaggedParams: string[] = [];
      parsed.searchParams.forEach((value, paramName) => {
        if (SENSITIVE_QUERY_KEYS.has(paramName.toLowerCase())) {
          flaggedParams.push(`${paramName}=${maskOAuthToken(value)}`);
        }
        const jwtInParam = tryParseJwtForAudit(value);
        if (jwtInParam) {
          flaggedParams.push(`${paramName}=[JWT ${jwtInParam.maskedPreview}]`);
          collectJwtFindings(jwtInParam, `${ep} (Query ?${paramName})`, 'network', entry.id, nowMs, addFinding);
        }
      });
      if (flaggedParams.length > 0) {
        addFinding({
          ruleId: 'SEC-URL-02',
          title: 'Sensitive Credential / Token Passed in URL Query String',
          severity: 'high',
          category: 'owasp-top10',
          owaspRef: 'A02:2021 Cryptographic Failures',
          endpoint: ep,
          sourceType: 'network',
          sourceId: entry.id,
          description:
            'Credentials or tokens placed in query strings leak via browser history, server access logs, and Referer headers.',
          evidence: `Masked query parameter(s): ${flaggedParams.join(', ')}`,
          remediation: 'Transmit bearer tokens and secrets strictly in Authorization headers or POST bodies.',
        });
      }
    } catch {
      // Ignore malformed URLs
    }

    // 3. Stack trace / SQL error exposure in response body
    if (entry.responseBodySnippet && STACK_TRACE_REGEX.test(entry.responseBodySnippet)) {
      const match = entry.responseBodySnippet.match(STACK_TRACE_REGEX);
      addFinding({
        ruleId: 'SEC-ERR-03',
        title: 'Verbose Stack Trace or Database Error Disclosure',
        severity: 'high',
        category: 'owasp-top10',
        owaspRef: 'A05:2021 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'The response body leaks internal stack frames, runtime exceptions, or SQL engine diagnostics.',
        evidence: `Matched signature "${match?.[0] || 'exception'}" in HTTP ${entry.status} response`,
        remediation: 'Return generic error payloads to clients and log full stack traces strictly server-side.',
      });
    }

    // 4. GraphQL Introspection check
    if (
      entry.status >= 200 &&
      entry.status < 300 &&
      entry.requestBody &&
      /(__schema|__type\s*\()/i.test(entry.requestBody)
    ) {
      addFinding({
        ruleId: 'SEC-GQL-04',
        title: 'GraphQL Schema Introspection Enabled',
        severity: 'medium',
        category: 'owasp-top10',
        owaspRef: 'A05:2021 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'An HTTP 200 response answered a GraphQL __schema/__type introspection query, exposing full API schema structure.',
        evidence: `GraphQL introspection query returned HTTP ${entry.status}`,
        remediation: 'Disable GraphQL introspection in production environments and require authenticated schema access.',
      });
    }

    // 5. CORS evaluation
    const acao = resHeaders['access-control-allow-origin']?.trim();
    const acac = resHeaders['access-control-allow-credentials']?.trim().toLowerCase();

    if (acao === '*' && acac === 'true') {
      addFinding({
        ruleId: 'CORS-WILDCARD-CREDS',
        title: 'Wildcard CORS ("*") Combined With Allow-Credentials: true',
        severity: 'critical',
        category: 'cors-headers',
        owaspRef: 'A01:2021 Broken Access Control',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'Response pairs Access-Control-Allow-Origin: * with Access-Control-Allow-Credentials: true, indicating broken cross-origin trust configuration.',
        evidence: `Access-Control-Allow-Origin: ${acao} | Access-Control-Allow-Credentials: ${acac}`,
        remediation:
          'Maintain a strict origin allowlist on the server and never combine wildcard CORS with credentials.',
      });
    } else if (acao === 'null') {
      addFinding({
        ruleId: 'CORS-NULL-ORIGIN',
        title: 'Permissive CORS Allows Untrusted "null" Origin',
        severity: 'high',
        category: 'cors-headers',
        owaspRef: 'A01:2021 Broken Access Control',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'Allowing the opaque "null" origin lets sandboxed iframes or local files forge cross-origin requests.',
        evidence: `Access-Control-Allow-Origin: null${acac === 'true' ? ' (with Allow-Credentials: true)' : ''}`,
        remediation: 'Remove "null" from Access-Control-Allow-Origin allowlists.',
      });
    } else if (acao === '*' && (isSensitiveApiPath(entry.url) || Boolean(reqHeaders['authorization']))) {
      addFinding({
        ruleId: 'CORS-WILDCARD-API',
        title: 'Overly Permissive Wildcard CORS ("*") on Sensitive API Route',
        severity: 'medium',
        category: 'cors-headers',
        owaspRef: 'API8:2023 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'Sensitive/authenticated API endpoint returns Access-Control-Allow-Origin: *, allowing any origin to read responses.',
        evidence: `Access-Control-Allow-Origin: * on ${entry.path || entry.url}`,
        remediation: 'Restrict Access-Control-Allow-Origin to explicit trusted frontend origins.',
      });
    } else if (!acao && isApi) {
      addFinding({
        ruleId: 'CORS-MISSING-API',
        title: 'Missing Access-Control-Allow-Origin (CORS) Header on API Endpoint',
        severity: 'low',
        category: 'cors-headers',
        owaspRef: 'API8:2023 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'API response omits explicit CORS policy headers (Access-Control-Allow-Origin / Vary: Origin), which can block legitimate cross-origin apps or cause inconsistent browser behavior.',
        evidence: `Status ${entry.status} · No Access-Control-Allow-Origin header present`,
        remediation:
          'Configure explicit CORS middleware with an allowlisted origin and Vary: Origin header on API routes.',
      });
    }

    // 6. Security headers checks
    if (isHttps && !resHeaders['strict-transport-security']) {
      addFinding({
        ruleId: 'HDR-HSTS-MISSING',
        title: 'Missing Strict-Transport-Security (HSTS) Header',
        severity: 'medium',
        category: 'cors-headers',
        owaspRef: 'A05:2021 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description: 'HTTPS endpoint lacks an HSTS policy to prevent SSL-stripping downgrade attacks.',
        evidence: 'Missing header: Strict-Transport-Security',
        remediation: 'Add Strict-Transport-Security: max-age=31536000; includeSubDomains on HTTPS responses.',
      });
    }

    const csp = resHeaders['content-security-policy'] || '';
    if (isHtml && !csp) {
      addFinding({
        ruleId: 'HDR-CSP-MISSING',
        title: 'Missing Content-Security-Policy (CSP) Header on Document',
        severity: 'medium',
        category: 'cors-headers',
        owaspRef: 'A05:2021 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'HTML document does not enforce a Content-Security-Policy, increasing XSS impact if untrusted input is rendered.',
        evidence: `Content-Type: ${contentType || 'document'} · Missing Content-Security-Policy`,
        remediation:
          "Define a strict Content-Security-Policy (e.g. default-src 'self'; object-src 'none'; frame-ancestors 'none').",
      });
    }

    if ((isHtml || isJson) && resHeaders['x-content-type-options']?.toLowerCase() !== 'nosniff') {
      addFinding({
        ruleId: 'HDR-NOSNIFF-MISSING',
        title: 'Missing X-Content-Type-Options: nosniff Header',
        severity: 'low',
        category: 'cors-headers',
        owaspRef: 'A05:2021 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'Response omits X-Content-Type-Options: nosniff, allowing MIME-type sniffing in legacy or misconfigured clients.',
        evidence: `X-Content-Type-Options: ${resHeaders['x-content-type-options'] || '<missing>'}`,
        remediation: 'Set X-Content-Type-Options: nosniff on all HTTP responses.',
      });
    }

    if (isHtml && !resHeaders['x-frame-options'] && !/frame-ancestors\s+/i.test(csp)) {
      addFinding({
        ruleId: 'HDR-CLICKJACK-MISSING',
        title: 'Missing Clickjacking Protection (X-Frame-Options / frame-ancestors)',
        severity: 'low',
        category: 'cors-headers',
        owaspRef: 'A01:2021 Broken Access Control',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'HTML document allows arbitrary framing because neither X-Frame-Options nor CSP frame-ancestors is configured.',
        evidence: 'Missing X-Frame-Options and CSP frame-ancestors directive',
        remediation: "Set X-Frame-Options: DENY (or SAMEORIGIN) alongside CSP frame-ancestors 'self'.",
      });
    }

    const poweredBy = resHeaders['x-powered-by'];
    const serverHdr = resHeaders['server'];
    if (poweredBy || (serverHdr && /\d+\.\d+/.test(serverHdr))) {
      addFinding({
        ruleId: 'HDR-SERVER-LEAK',
        title: 'Server Technology / Version Header Disclosure',
        severity: 'info',
        category: 'cors-headers',
        owaspRef: 'A05:2021 Security Misconfiguration',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'Response headers advertise backend framework or exact server version numbers, aiding automated fingerprinting.',
        evidence: [poweredBy ? `X-Powered-By: ${poweredBy}` : '', serverHdr ? `Server: ${serverHdr}` : '']
          .filter(Boolean)
          .join(' | '),
        remediation: 'Disable X-Powered-By (e.g. app.disable("x-powered-by") in Express) and strip exact Server versions.',
      });
    }

    // 7. Rate limit telemetry check on sensitive POST / API routes
    if (
      (entry.method.toUpperCase() === 'POST' || /login|auth|token|rate-limited/i.test(entry.url)) &&
      isApi &&
      entry.status !== 429 &&
      !resHeaders['x-ratelimit-limit'] &&
      !resHeaders['ratelimit-limit'] &&
      !resHeaders['retry-after']
    ) {
      addFinding({
        ruleId: 'SEC-RATE-05',
        title: 'API / Auth Endpoint Lacks Rate-Limit Headers',
        severity: 'low',
        category: 'owasp-top10',
        owaspRef: 'API4:2023 Unrestricted Resource Consumption',
        endpoint: ep,
        sourceType: 'network',
        sourceId: entry.id,
        description:
          'Endpoint does not emit X-RateLimit-Limit or RateLimit-Limit telemetry headers to signal abuse throttling.',
        evidence: `HTTP ${entry.status} without RateLimit headers`,
        remediation:
          'Apply per-IP / per-user rate limiting middleware and return standard RateLimit-* / Retry-After headers.',
      });
    }

    // 8. Set-Cookie header audit
    const setCookieRaw = resHeaders['set-cookie'];
    if (setCookieRaw) {
      const attrs = parseSetCookieAttributes(setCookieRaw);
      if (isAuthCookieName(attrs.name) && !attrs.httpOnly) {
        addFinding({
          ruleId: 'CK-HTTPONLY-MISSING',
          title: `Session Cookie "${attrs.name}" Set Without HttpOnly Flag`,
          severity: 'high',
          category: 'cookies-storage',
          owaspRef: 'A07:2021 Identification & Auth Failures',
          endpoint: `${ep} · Cookie ${attrs.name}`,
          sourceType: 'network',
          sourceId: entry.id,
          description:
            'Authentication or session cookie can be read via document.cookie by injected JavaScript.',
          evidence: `Set-Cookie "${attrs.name}" missing HttpOnly attribute`,
          remediation: 'Mark session and authentication cookies with HttpOnly, Secure, and SameSite=Lax/Strict.',
        });
      }
      if (!isLoopback && !attrs.secure) {
        addFinding({
          ruleId: 'CK-SECURE-MISSING',
          title: `Cookie "${attrs.name}" Missing Secure Flag on External Origin`,
          severity: 'medium',
          category: 'cookies-storage',
          owaspRef: 'A02:2021 Cryptographic Failures',
          endpoint: `${ep} · Cookie ${attrs.name}`,
          sourceType: 'network',
          sourceId: entry.id,
          description: 'Cookie may be sent over insecure HTTP connections if the Secure attribute is omitted.',
          evidence: `Set-Cookie "${attrs.name}" lacks Secure flag`,
          remediation: 'Add the Secure attribute to all cookies on production HTTPS domains.',
        });
      }
    }

    // 9. JWTs appearing inside JSON response snippets
    if (entry.responseBodySnippet) {
      const matches = entry.responseBodySnippet.match(JWT_TOKEN_REGEX) || [];
      for (const token of matches.slice(0, 3)) {
        const parsedJwt = tryParseJwtForAudit(token);
        if (parsedJwt) {
          collectJwtFindings(parsedJwt, `${ep} (Response Body)`, 'network', entry.id, nowMs, addFinding);
        }
      }
    }
  }

  // 10. Live Chromium Cookies audit (flags + JWT cookie payloads)
  for (const ck of cookies) {
    const isLoopback = isLoopbackHost(ck.domain);
    const cookieLabel = `Cookie: ${ck.name} (${ck.domain}${ck.path})`;
    if (isAuthCookieName(ck.name) && !ck.httpOnly) {
      addFinding({
        ruleId: 'CK-HTTPONLY-MISSING',
        title: `Live Session Cookie "${ck.name}" Missing HttpOnly Flag`,
        severity: 'high',
        category: 'cookies-storage',
        owaspRef: 'A07:2021 Identification & Auth Failures',
        endpoint: cookieLabel,
        sourceType: 'cookie',
        description:
          'Active Chromium session cookie is accessible to client-side JavaScript (HttpOnly=false).',
        evidence: `Domain=${ck.domain}, HttpOnly=${Boolean(ck.httpOnly)}, SameSite=${ck.sameSite || 'unspecified'}`,
        remediation: 'Re-issue the session cookie server-side with HttpOnly enabled.',
      });
    }
    if ((ck.sameSite === 'None' && !ck.secure) || (!isLoopback && !ck.secure)) {
      addFinding({
        ruleId: 'CK-SECURE-MISSING',
        title: `Live Cookie "${ck.name}" Missing Secure Attribute`,
        severity: 'medium',
        category: 'cookies-storage',
        owaspRef: 'A02:2021 Cryptographic Failures',
        endpoint: cookieLabel,
        sourceType: 'cookie',
        description:
          ck.sameSite === 'None'
            ? 'SameSite=None requires the Secure flag in modern browsers and must only be sent over HTTPS.'
            : 'Non-loopback cookie is missing the Secure attribute.',
        evidence: `Domain=${ck.domain}, Secure=${Boolean(ck.secure)}, SameSite=${ck.sameSite || 'unspecified'}`,
        remediation: 'Set Secure=true on cookies, especially when SameSite=None is configured.',
      });
    }
    if (isAuthCookieName(ck.name) && (!ck.sameSite || ck.sameSite === 'None')) {
      addFinding({
        ruleId: 'CK-SAMESITE-WEAK',
        title: `Auth Cookie "${ck.name}" Allows Cross-Site Transmission (SameSite=${ck.sameSite || 'Unset'})`,
        severity: 'low',
        category: 'cookies-storage',
        owaspRef: 'A01:2021 Broken Access Control',
        endpoint: cookieLabel,
        sourceType: 'cookie',
        description:
          'Auth cookies with SameSite=None or unset SameSite can be included in cross-site requests, raising CSRF exposure.',
        evidence: `SameSite=${ck.sameSite || 'Unset'} on ${ck.domain}`,
        remediation: 'Set SameSite=Lax or SameSite=Strict on session cookies and pair with anti-CSRF tokens.',
      });
    }

    const parsedJwt = tryParseJwtForAudit(ck.value);
    if (parsedJwt) {
      collectJwtFindings(parsedJwt, cookieLabel, 'cookie', undefined, nowMs, addFinding);
    }
  }

  // 11. OAuth Token Vault audit (JWT structure + scope/pattern hygiene)
  for (const tok of oauthTokens) {
    const label = `OAuth Vault: ${tok.name}`;
    const parsedJwt = tryParseJwtForAudit(tok.accessToken);
    if (parsedJwt) {
      collectJwtFindings(parsedJwt, label, 'oauth-token', tok.id, nowMs, addFinding);
    }
    const cleanPattern = (tok.urlPattern || '').trim().toLowerCase();
    if (tok.enabled && (cleanPattern === '*' || cleanPattern === '<all_urls>')) {
      addFinding({
        ruleId: 'JWT-WILDCARD-SCOPE',
        title: `OAuth Vault Token "${tok.name}" Uses Wildcard URL Pattern ("${tok.urlPattern}")`,
        severity: 'medium',
        category: 'jwt-weakness',
        owaspRef: 'A02:2021 Cryptographic Failures',
        endpoint: label,
        sourceType: 'oauth-token',
        sourceId: tok.id,
        description:
          'Enabled auto-injection rule matches every outbound host (*), risking accidental bearer token leakage to third-party origins.',
        evidence: `urlPattern="${tok.urlPattern}" · Token: ${maskOAuthToken(tok.accessToken)}`,
        remediation: 'Restrict urlPattern to the exact API host (e.g. api.staging.internal or 127.0.0.1:3000).',
      });
    } else if (tok.enabled && cleanPattern.startsWith('http://') && !isLoopbackHost(cleanPattern)) {
      addFinding({
        ruleId: 'SEC-HTTP-01',
        title: `OAuth Vault Token "${tok.name}" Targets Plaintext HTTP Origin`,
        severity: 'high',
        category: 'owasp-top10',
        owaspRef: 'A02:2021 Cryptographic Failures',
        endpoint: label,
        sourceType: 'oauth-token',
        sourceId: tok.id,
        description:
          'Sending Authorization headers over unencrypted external HTTP allows trivial passive interception.',
        evidence: `urlPattern="${tok.urlPattern}" · Token: ${maskOAuthToken(tok.accessToken)}`,
        remediation: 'Update the target endpoint and token pattern to https://.',
      });
    }
  }

  const findings = Array.from(findingsMap.values()).sort((a, b) => {
    const diff = SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity];
    if (diff !== 0) return diff;
    return b.occurrences - a.occurrences || a.ruleId.localeCompare(b.ruleId);
  });

  const counts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
    corsHeaderCount: 0,
    jwtWeaknessCount: 0,
    owaspCount: 0,
    cookieCount: 0,
  };

  for (const f of findings) {
    counts[f.severity] += 1;
    if (f.category === 'cors-headers') counts.corsHeaderCount += 1;
    else if (f.category === 'jwt-weakness') counts.jwtWeaknessCount += 1;
    else if (f.category === 'owasp-top10') counts.owaspCount += 1;
    else if (f.category === 'cookies-storage') counts.cookieCount += 1;
  }

  const penalty =
    counts.critical * 20 +
    counts.high * 12 +
    counts.medium * 6 +
    counts.low * 2;
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade: SecurityScanSummary['grade'] =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';

  return {
    scannedAt: new Date(nowMs).toISOString(),
    findings,
    summary: {
      totalFindings: findings.length,
      ...counts,
      endpointsScanned,
      cookiesScanned: cookies.length,
      tokensScanned: oauthTokens.length,
      score,
      grade,
    },
  };
}

export function exportSecurityReportMarkdown(report: SecurityScanReport): string {
  const s = report.summary;
  const lines: string[] = [
    '# PrismQA Automated API Security Vulnerability Report',
    '',
    `- **Scanned At**: ${report.scannedAt}`,
    `- **Security Posture Score**: ${s.score}/100 (Grade **${s.grade}**)`,
    `- **Scope**: ${s.endpointsScanned} HTTP request(s), ${s.cookiesScanned} cookie(s), ${s.tokensScanned} OAuth vault token(s)`,
    `- **Findings**: ${s.totalFindings} total (${s.critical} Critical, ${s.high} High, ${s.medium} Medium, ${s.low} Low, ${s.info} Info)`,
    '',
    '## Findings',
    '',
  ];

  if (report.findings.length === 0) {
    lines.push('No OWASP Top 10, CORS/Header, Cookie, or JWT vulnerabilities detected in current scope.');
    return lines.join('\n');
  }

  for (const f of report.findings) {
    lines.push(`### [${f.severity.toUpperCase()}] ${f.title} (${f.ruleId})`);
    lines.push(`- **Standard**: ${f.owaspRef}`);
    lines.push(`- **Target**: \`${f.endpoint}\` (occurrences: ${f.occurrences})`);
    lines.push(`- **Description**: ${f.description}`);
    lines.push(`- **Evidence**: \`${f.evidence}\``);
    lines.push(`- **Remediation**: ${f.remediation}`);
    lines.push('');
  }

  return lines.join('\n');
}

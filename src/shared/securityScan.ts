import { maskOAuthToken } from './oauth';
import {
  auditCorsAndSecurityHeaders,
  auditLiveCookies,
  endpointLabel,
  isAuthCookieName,
  isSensitiveApiPath,
  normalizeHeadersLower,
  parseSetCookieAttributes,
} from './securityHeaderAudit';
import {
  auditOAuthVaultTokens,
  collectJwtFindings,
  isLoopbackHost,
  JWT_TOKEN_REGEX,
  tryParseJwtForAudit,
  type AddSecurityFinding,
  type ParsedJwtStructure,
  type SecurityCategory,
  type SecurityFinding,
  type SecuritySeverity,
} from './securityJwtAudit';
import type { CookieItem, NetworkLogEntry, OAuthTokenEntry } from './types';

export {
  isLoopbackHost,
  tryParseJwtForAudit,
  type ParsedJwtStructure,
  type SecurityCategory,
  type SecurityFinding,
  type SecuritySeverity,
};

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

export interface RunSecurityScanInput {
  networkLogs: NetworkLogEntry[];
  cookies?: CookieItem[];
  oauthTokens?: OAuthTokenEntry[];
  nowMs?: number;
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

const STACK_TRACE_REGEX =
  /(SQLSTATE\[|SyntaxError:|ReferenceError:|TypeError:|Traceback \(most recent call last\)|at Object\.|Exception in thread|PDOException|ORA-\d{5}|pg_query\(\)|mysql_fetch)/i;

function auditNetworkEntry(
  entry: NetworkLogEntry,
  nowMs: number,
  addFinding: AddSecurityFinding,
): void {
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

  // 5 & 6. CORS + Security headers checks
  auditCorsAndSecurityHeaders(
    entry,
    ep,
    reqHeaders,
    resHeaders,
    { isHtml, isJson, isApi, isHttps, contentType },
    addFinding,
  );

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

function summarizeSecurityFindings(
  findings: SecurityFinding[],
  scope: { endpointsScanned: number; cookiesScanned: number; tokensScanned: number },
): SecurityScanSummary {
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
    totalFindings: findings.length,
    ...counts,
    endpointsScanned: scope.endpointsScanned,
    cookiesScanned: scope.cookiesScanned,
    tokensScanned: scope.tokensScanned,
    score,
    grade,
  };
}

export function runSecurityVulnerabilityScan(input: RunSecurityScanInput): SecurityScanReport {
  const nowMs = input.nowMs ?? Date.now();
  const cookies = input.cookies || [];
  const oauthTokens = input.oauthTokens || [];
  const findingsMap = new Map<string, SecurityFinding>();

  const addFinding: AddSecurityFinding = (raw) => {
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
    auditNetworkEntry(entry, nowMs, addFinding);
  }

  auditLiveCookies(cookies, nowMs, addFinding);
  auditOAuthVaultTokens(oauthTokens, nowMs, addFinding);

  const findings = Array.from(findingsMap.values()).sort((a, b) => {
    const diff = SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity];
    if (diff !== 0) return diff;
    return b.occurrences - a.occurrences || a.ruleId.localeCompare(b.ruleId);
  });

  return {
    scannedAt: new Date(nowMs).toISOString(),
    findings,
    summary: summarizeSecurityFindings(findings, {
      endpointsScanned,
      cookiesScanned: cookies.length,
      tokensScanned: oauthTokens.length,
    }),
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

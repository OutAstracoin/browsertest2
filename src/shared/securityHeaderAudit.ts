import {
  collectJwtFindings,
  isLoopbackHost,
  tryParseJwtForAudit,
  type AddSecurityFinding,
} from './securityJwtAudit';
import type { CookieItem, NetworkLogEntry } from './types';

export function normalizeHeadersLower(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [k, v] of Object.entries(headers)) {
    out[k.toLowerCase()] = String(v ?? '');
  }
  return out;
}

export function isSensitiveApiPath(urlOrPath: string): boolean {
  return /(\/api\/|\/auth|\/login|\/oauth|\/graphql|\/token|\/admin|\/account|\/user|\/session)/i.test(
    urlOrPath,
  );
}

export function endpointLabel(entry: NetworkLogEntry): string {
  try {
    const parsed = new URL(entry.url);
    return `${entry.method.toUpperCase()} ${parsed.origin}${parsed.pathname}`;
  } catch {
    return `${entry.method.toUpperCase()} ${entry.host || ''}${entry.path || entry.url}`;
  }
}

export function parseSetCookieAttributes(headerVal: string): {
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

export function isAuthCookieName(name: string): boolean {
  return /(session|sess|auth|token|jwt|sid|refresh|bearer|id_token|access_token)/i.test(name);
}

export function auditCorsAndSecurityHeaders(
  entry: NetworkLogEntry,
  ep: string,
  reqHeaders: Record<string, string>,
  resHeaders: Record<string, string>,
  flags: { isHtml: boolean; isJson: boolean; isApi: boolean; isHttps: boolean; contentType: string },
  addFinding: AddSecurityFinding,
): void {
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
  } else if (!acao && flags.isApi) {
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

  if (flags.isHttps && !resHeaders['strict-transport-security']) {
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
  if (flags.isHtml && !csp) {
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
      evidence: `Content-Type: ${flags.contentType || 'document'} · Missing Content-Security-Policy`,
      remediation:
        "Define a strict Content-Security-Policy (e.g. default-src 'self'; object-src 'none'; frame-ancestors 'none').",
    });
  }

  if ((flags.isHtml || flags.isJson) && resHeaders['x-content-type-options']?.toLowerCase() !== 'nosniff') {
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

  if (flags.isHtml && !resHeaders['x-frame-options'] && !/frame-ancestors\s+/i.test(csp)) {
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
}

export function auditLiveCookies(
  cookies: CookieItem[],
  nowMs: number,
  addFinding: AddSecurityFinding,
): void {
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
}

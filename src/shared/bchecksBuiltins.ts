import type { BCheckScript } from './types';

export function createDefaultBCheckScripts(): BCheckScript[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'bcheck-missing-csp-hsts',
      name: 'Missing Content-Security-Policy Header',
      enabled: true,
      script: `metadata:
    language: v2-beta
    name: "Missing Content-Security-Policy Header"
    description: "Flags HTML or JSON responses that omit a Content-Security-Policy header."
    author: "PrismQA Defensive Rules"
    tags: "headers", "passive", "csp"

given response then
    if {base.response.status_code} is "200" and {base.response.headers} not matches "content-security-policy:" then
        report issue:
            severity: low
            confidence: certain
            detail: "Response from {base.request.url} returned HTTP 200 without a Content-Security-Policy header."
            remediation: "Add a restrictive Content-Security-Policy response header to limit untrusted script execution."
    end if`,
      updatedAt: now,
    },
    {
      id: 'bcheck-server-fingerprint',
      name: 'Exposed Server / X-Powered-By Header',
      enabled: true,
      script: `metadata:
    language: v2-beta
    name: "Exposed Server / X-Powered-By Header"
    description: "Detects server framework version disclosure headers in captured HTTP responses."
    author: "PrismQA Defensive Rules"
    tags: "headers", "hardening"

given response then
    if {base.response.headers} matches "(x-powered-by|server):\\s*(express|php|asp\\.net|apache/[0-9])" then
        report issue:
            severity: info
            confidence: firm
            detail: "Response headers on {base.request.url} reveal backend server or framework technology details."
            remediation: "Disable X-Powered-By and minimize Server version banners in production reverse proxies."
    end if`,
      updatedAt: now,
    },
    {
      id: 'bcheck-insecure-cookie-flags',
      name: 'Session Cookie Missing HttpOnly or Secure',
      enabled: true,
      script: `metadata:
    language: v2-beta
    name: "Session Cookie Missing HttpOnly or Secure"
    description: "Audits Set-Cookie response headers for missing HttpOnly or SameSite protections."
    author: "PrismQA Defensive Rules"
    tags: "cookies", "session-security"

given response then
    if {base.response.headers} matches "set-cookie:" and {base.response.headers} not matches "httponly" then
        report issue:
            severity: medium
            confidence: firm
            detail: "A Set-Cookie header on {base.request.url} was observed without the HttpOnly attribute."
            remediation: "Mark sensitive session cookies with HttpOnly, Secure, and SameSite=Lax or Strict."
    end if`,
      updatedAt: now,
    },
    {
      id: 'bcheck-verbose-error-leak',
      name: 'Verbose Stack Trace or Internal Error Disclosure',
      enabled: true,
      script: `metadata:
    language: v2-beta
    name: "Verbose Stack Trace or Internal Error Disclosure"
    description: "Flags response bodies containing stack traces, SQL errors, or unhandled debug diagnostics."
    author: "PrismQA Defensive Rules"
    tags: "diagnostics", "data-leak"

given response then
    if {base.response.body} matches "(TypeError:|ReferenceError:|at\\s+[A-Za-z0-9_]+\\s+\\([^)]+:[0-9]+:[0-9]+\\)|SQLITE_ERROR|ORA-[0-9]{5})" then
        report issue:
            severity: high
            confidence: firm
            detail: "Response body on {base.request.url} exposes internal runtime stack frames or database error strings."
            remediation: "Return sanitized error envelopes to clients and keep stack traces strictly in server-side logs."
    end if`,
      updatedAt: now,
    },
  ];
}

export function sanitizeBCheckScripts(raw: unknown): BCheckScript[] {
  if (!Array.isArray(raw)) return createDefaultBCheckScripts();
  const out: BCheckScript[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<BCheckScript>;
    if (typeof s.script !== 'string' || !s.script.trim()) continue;
    out.push({
      id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `bcheck-${Date.now()}-${out.length}`,
      name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : 'Untitled BCheck',
      enabled: s.enabled !== false,
      script: s.script,
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

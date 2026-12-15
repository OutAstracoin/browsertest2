import assert from 'node:assert/strict';
import test from 'node:test';
import { exportSecurityReportMarkdown, runSecurityVulnerabilityScan } from './securityScan';
import type { CookieItem, NetworkLogEntry, OAuthTokenEntry } from './types';

function makeB64UrlJson(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function makeLog(overrides: Partial<NetworkLogEntry> = {}): NetworkLogEntry {
  return {
    id: 'net-1',
    timestamp: '2026-12-14T12:00:00.000Z',
    method: 'GET',
    url: 'https://api.example.com/api/catalog',
    host: 'api.example.com',
    path: '/api/catalog',
    status: 200,
    statusText: 'OK',
    type: 'xhr',
    source: 'proxy',
    route: 'Direct',
    durationMs: 42,
    sizeBytes: 256,
    requestHeaders: {},
    responseHeaders: {
      'content-type': 'application/json',
      'strict-transport-security': 'max-age=31536000',
      'x-content-type-options': 'nosniff',
      'access-control-allow-origin': 'https://app.example.com',
    },
    ...overrides,
  };
}

test('detects critical CORS wildcard + Allow-Credentials and stack trace disclosure', () => {
  const report = runSecurityVulnerabilityScan({
    networkLogs: [
      makeLog({
        id: 'net-cors',
        url: 'https://api.example.com/api/users',
        path: '/api/users',
        status: 500,
        responseHeaders: {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
          'access-control-allow-credentials': 'true',
          'x-powered-by': 'Express 4.18.2',
        },
        responseBodySnippet: 'SyntaxError: Unexpected token at Object.parse (/srv/app/index.js:12)',
      }),
    ],
  });

  const ruleIds = new Set(report.findings.map((f) => f.ruleId));
  assert.ok(ruleIds.has('CORS-WILDCARD-CREDS'));
  assert.ok(ruleIds.has('SEC-ERR-03'));
  assert.ok(ruleIds.has('HDR-HSTS-MISSING'));
  assert.ok(ruleIds.has('HDR-NOSNIFF-MISSING'));
  assert.ok(ruleIds.has('HDR-SERVER-LEAK'));
  assert.equal(report.summary.critical, 1);
  assert.ok(report.summary.score < 100);
});

test('detects plaintext HTTP, leaked sensitive query params, and missing CORS on API route', () => {
  const report = runSecurityVulnerabilityScan({
    networkLogs: [
      makeLog({
        id: 'net-http',
        method: 'POST',
        url: 'http://staging.example.org/api/login?access_token=supersecretvalue123456',
        host: 'staging.example.org',
        path: '/api/login?access_token=supersecretvalue123456',
        responseHeaders: {
          'content-type': 'application/json',
          'set-cookie': 'session_id=abc123; Path=/; SameSite=Lax',
        },
      }),
    ],
  });

  const ruleIds = new Set(report.findings.map((f) => f.ruleId));
  assert.ok(ruleIds.has('SEC-HTTP-01'));
  assert.ok(ruleIds.has('SEC-URL-02'));
  assert.ok(ruleIds.has('CORS-MISSING-API'));
  assert.ok(ruleIds.has('CK-HTTPONLY-MISSING'));
  assert.ok(ruleIds.has('CK-SECURE-MISSING'));
  assert.ok(ruleIds.has('SEC-RATE-05'));

  // Ensure sensitive token value is NEVER echoed raw in evidence
  const urlFinding = report.findings.find((f) => f.ruleId === 'SEC-URL-02');
  assert.ok(urlFinding);
  assert.ok(!urlFinding.evidence.includes('supersecretvalue123456'));
});

test('audits JWT weaknesses (alg=none, missing exp, sensitive payload claims, wildcard vault scope)', () => {
  const nowSec = Math.floor(Date.UTC(2026, 11, 14, 12, 0, 0) / 1000);
  const nowMs = nowSec * 1000;

  const unsignedJwt = `${makeB64UrlJson({ alg: 'none', typ: 'JWT' })}.${makeB64UrlJson({
    sub: 'user-1',
    password: 'leaky-claim-value',
  })}.`;

  const expiredHs256Jwt = `${makeB64UrlJson({ alg: 'HS256', typ: 'JWT' })}.${makeB64UrlJson({
    sub: 'qa',
    exp: nowSec - 600,
  })}.sigpart123`;

  const tokens: OAuthTokenEntry[] = [
    {
      id: 'tok-1',
      name: 'Insecure QA Token',
      accessToken: unsignedJwt,
      tokenType: 'Bearer',
      headerName: 'Authorization',
      urlPattern: '*',
      enabled: true,
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:00:00.000Z',
    },
  ];

  const cookies: CookieItem[] = [
    {
      name: 'auth_jwt',
      value: expiredHs256Jwt,
      domain: 'api.example.com',
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: 'None',
    },
  ];

  const report = runSecurityVulnerabilityScan({
    networkLogs: [],
    cookies,
    oauthTokens: tokens,
    nowMs,
  });

  const rules = new Set(report.findings.map((f) => f.ruleId));
  assert.ok(rules.has('JWT-ALG-NONE'));
  assert.ok(rules.has('JWT-NO-EXP'));
  assert.ok(rules.has('JWT-SENSITIVE-CLAIMS'));
  assert.ok(rules.has('JWT-WILDCARD-SCOPE'));
  assert.ok(rules.has('JWT-EXPIRED'));
  assert.ok(rules.has('JWT-SYMMETRIC-NO-KID'));
  assert.ok(rules.has('CK-HTTPONLY-MISSING'));
  assert.ok(rules.has('CK-SECURE-MISSING'));
  assert.ok(!JSON.stringify(report).includes('leaky-claim-value'));

  const md = exportSecurityReportMarkdown(report);
  assert.ok(md.includes('PrismQA Automated API Security Vulnerability Report'));
  assert.ok(md.includes('JWT-ALG-NONE'));
});

test('returns clean grade A score when hardened traffic has proper headers and no issues', () => {
  const report = runSecurityVulnerabilityScan({
    networkLogs: [
      makeLog({
        id: 'clean-1',
        type: 'document',
        url: 'https://app.example.com/',
        host: 'app.example.com',
        path: '/',
        responseHeaders: {
          'content-type': 'text/html; charset=utf-8',
          'strict-transport-security': 'max-age=31536000; includeSubDomains',
          'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
        },
      }),
    ],
  });

  assert.equal(report.summary.totalFindings, 0);
  assert.equal(report.summary.score, 100);
  assert.equal(report.summary.grade, 'A');
});

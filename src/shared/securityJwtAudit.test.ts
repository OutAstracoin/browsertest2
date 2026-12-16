import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditOAuthVaultTokens,
  collectJwtFindings,
  isLoopbackHost,
  tryParseJwtForAudit,
  type SecurityFinding,
} from './securityJwtAudit';
import type { OAuthTokenEntry } from './types';

function makeJwt(header: Record<string, unknown>, payload: Record<string, unknown>, sig = 'sig123'): string {
  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return sig ? `${b64(header)}.${b64(payload)}.${sig}` : `${b64(header)}.${b64(payload)}.`;
}

test('isLoopbackHost distinguishes loopback origins from external hosts', () => {
  assert.equal(isLoopbackHost('http://127.0.0.1:3000/api'), true);
  assert.equal(isLoopbackHost('localhost:8080'), true);
  assert.equal(isLoopbackHost('app.localhost'), true);
  assert.equal(isLoopbackHost('[::1]:3000'), true);
  assert.equal(isLoopbackHost('https://api.example.com'), false);
  assert.equal(isLoopbackHost(''), false);
});

test('tryParseJwtForAudit strips Bearer prefix and identifies unsigned tokens', () => {
  const signed = tryParseJwtForAudit(`Bearer ${makeJwt({ alg: 'RS256' }, { sub: 'u1' }, 'abc')}`);
  assert.ok(signed);
  assert.equal(signed.hasSignature, true);
  assert.equal(signed.header.alg, 'RS256');

  const unsigned = tryParseJwtForAudit(makeJwt({ alg: 'none' }, { sub: 'u1' }, ''));
  assert.ok(unsigned);
  assert.equal(unsigned.hasSignature, false);

  assert.equal(tryParseJwtForAudit('not-a-jwt-token'), null);
});

test('collectJwtFindings flags expired, long-TTL, and symmetric-no-kid tokens', () => {
  const nowMs = Date.UTC(2026, 0, 1);
  const nowSec = Math.floor(nowMs / 1000);
  const findings: Array<Omit<SecurityFinding, 'id' | 'occurrences'>> = [];

  const expiredJwt = tryParseJwtForAudit(
    makeJwt({ alg: 'HS256' }, { sub: 'u1', exp: nowSec - 60 }, 'sig'),
  );
  assert.ok(expiredJwt);
  collectJwtFindings(expiredJwt, 'OAuth Vault: Expired', 'oauth-token', 'tok-1', nowMs, (f) => findings.push(f));
  assert.ok(findings.some((f) => f.ruleId === 'JWT-EXPIRED'));
  assert.ok(findings.some((f) => f.ruleId === 'JWT-SYMMETRIC-NO-KID'));

  const longTtlFindings: Array<Omit<SecurityFinding, 'id' | 'occurrences'>> = [];
  const longJwt = tryParseJwtForAudit(
    makeJwt({ alg: 'RS256', kid: 'k1' }, { sub: 'u2', iat: nowSec, exp: nowSec + 45 * 86400 }, 'sig'),
  );
  assert.ok(longJwt);
  collectJwtFindings(longJwt, 'OAuth Vault: Long', 'oauth-token', 'tok-2', nowMs, (f) => longTtlFindings.push(f));
  assert.deepEqual(
    longTtlFindings.map((f) => f.ruleId),
    ['JWT-LONG-TTL'],
  );
});

test('auditOAuthVaultTokens flags wildcard patterns and plaintext external HTTP targets', () => {
  const findings: Array<Omit<SecurityFinding, 'id' | 'occurrences'>> = [];
  const tokens: OAuthTokenEntry[] = [
    {
      id: 't1',
      name: 'Wildcard Token',
      accessToken: 'opaque-secret-token-1234',
      tokenType: 'Bearer',
      headerName: 'Authorization',
      urlPattern: '*',
      enabled: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 't2',
      name: 'Plaintext External',
      accessToken: 'opaque-secret-token-5678',
      tokenType: 'Bearer',
      headerName: 'Authorization',
      urlPattern: 'http://api.staging.example.com',
      enabled: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 't3',
      name: 'Loopback Dev',
      accessToken: 'opaque-secret-token-9999',
      tokenType: 'Bearer',
      headerName: 'Authorization',
      urlPattern: 'http://127.0.0.1:3000',
      enabled: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  auditOAuthVaultTokens(tokens, Date.UTC(2026, 0, 1), (f) => findings.push(f));
  assert.deepEqual(
    findings.map((f) => f.ruleId),
    ['JWT-WILDCARD-SCOPE', 'SEC-HTTP-01'],
  );
});

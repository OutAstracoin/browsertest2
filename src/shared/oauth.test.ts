import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyOAuthScope,
  decodeJwtPreview,
  findMatchingOAuthToken,
  injectOAuthTokenHeader,
  inspectOAuthTokenScopes,
  isOAuthTokenExpired,
  maskOAuthToken,
  matchGrantedScope,
  parseScopeList,
  redactAuthorizationHeaders,
  validateOAuthPermissions,
} from './oauth';
import type { OAuthTokenEntry } from './types';

function makeSampleJwt(
  expEpochSec: number,
  extraPayload: Record<string, unknown> = {},
  headerOverride: Record<string, unknown> = {},
): string {
  const b64url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64url({ alg: 'HS256', typ: 'JWT', ...headerOverride })}.${b64url({
    sub: 'qa-user',
    iss: 'prismqa-auth',
    aud: ['prismqa-api'],
    scope: 'read write',
    exp: expEpochSec,
    ...extraPayload,
  })}.sig1234`;
}

describe('OAuth token vault helpers', () => {
  const futureExp = Math.floor((Date.now() + 3600_000) / 1000);
  const pastExp = Math.floor((Date.now() - 3600_000) / 1000);

  const tokens: OAuthTokenEntry[] = [
    {
      id: 'tok-1',
      name: 'Sandbox API Token',
      accessToken: makeSampleJwt(futureExp),
      tokenType: 'Bearer',
      headerName: 'Authorization',
      urlPattern: '127.0.0.1:3000',
      scope: 'read write',
      enabled: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'tok-2',
      name: 'Disabled Token',
      accessToken: 'secret-disabled-token-9999',
      tokenType: 'Bearer',
      headerName: 'Authorization',
      urlPattern: '*',
      enabled: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  it('decodes JWT headers, claims, and expiry flags', () => {
    const decoded = decodeJwtPreview(tokens[0].accessToken);
    assert.equal(decoded.isJwt, true);
    assert.equal(decoded.header?.alg, 'HS256');
    assert.equal(decoded.payload?.sub, 'qa-user');
    assert.equal(decoded.isExpired, false);

    const expiredJwt = decodeJwtPreview(makeSampleJwt(pastExp));
    assert.equal(expiredJwt.isJwt, true);
    assert.equal(expiredJwt.isExpired, true);
  });

  it('matches enabled tokens by host pattern and skips disabled tokens', () => {
    const matched = findMatchingOAuthToken('http://127.0.0.1:3000/api/sandbox/oauth-whoami', tokens);
    assert.equal(matched?.id, 'tok-1');

    const miss = findMatchingOAuthToken('https://unrelated.example.org/data', tokens);
    assert.equal(miss, null);
  });

  it('injects Authorization header on outbound request while redacting logged headers', () => {
    const result = injectOAuthTokenHeader(
      'http://127.0.0.1:3000/api/sandbox/oauth-whoami',
      { Accept: 'application/json' },
      tokens,
    );
    assert.equal(result.matchedToken?.id, 'tok-1');
    assert.ok(result.headers.Authorization.startsWith('Bearer '));
    assert.ok(result.headers.Authorization.includes(tokens[0].accessToken));
    assert.equal(
      result.loggedHeaders.Authorization,
      `[REDACTED Bearer ${maskOAuthToken(tokens[0].accessToken)}]`,
    );
    assert.equal(result.loggedHeaders.Authorization.includes(tokens[0].accessToken), false);
  });

  it('redacts existing Authorization headers safely', () => {
    const redacted = redactAuthorizationHeaders({
      Authorization: 'Bearer my-super-secret-value-5678',
      Accept: 'application/json',
    });
    assert.equal(redacted.Authorization, '[REDACTED Bearer ***5678]');
    assert.equal(redacted.Accept, 'application/json');
    assert.equal(isOAuthTokenExpired({ ...tokens[0], accessToken: makeSampleJwt(pastExp) }), true);
  });

  it('keeps one case-insensitive custom OAuth header and masks the final value in traffic logs', () => {
    const token = { ...tokens[0], headerName: 'X-Session', urlPattern: '*' };
    const { headers } = injectOAuthTokenHeader('https://example.test/', {
      'x-session': 'stale', 'X-Session': 'other',
    }, [token]);
    assert.deepEqual(Object.keys(headers), ['x-session']);
    assert.equal(headers['x-session'], 'Bearer ' + token.accessToken);
    assert.equal(redactAuthorizationHeaders(headers, token.headerName)['x-session'], '[REDACTED]');
    for (const headerName of ['Proxy-Authorization', 'Content-Length', 'Bad Header']) {
      const result = injectOAuthTokenHeader('https://example.test/', {}, [{ ...token, headerName }]);
      assert.deepEqual(result.headers, {});
    }
  });

  it('inspects scopes across metadata, scope, scp, permissions, and roles and flags drift/risks', () => {
    assert.deepEqual(parseScopeList('sandbox:read, orders:write;\nsandbox:read'), [
      'sandbox:read',
      'orders:write',
    ]);
    assert.equal(classifyOAuthScope('sandbox:read').risk, 'standard');
    assert.equal(classifyOAuthScope('orders:write').risk, 'write');
    assert.equal(classifyOAuthScope('admin:delete').risk, 'privileged');
    assert.equal(classifyOAuthScope('sandbox:*').isWildcard, true);

    const richToken: OAuthTokenEntry = {
      ...tokens[0],
      scope: 'sandbox:read legacy:scope',
      accessToken: makeSampleJwt(
        futureExp,
        {
          scope: 'sandbox:read sandbox:*',
          scp: ['orders:write'],
          permissions: ['billing:export'],
          realm_access: { roles: ['qa-auditor'] },
        },
        { alg: 'none' },
      ),
    };

    const inspection = inspectOAuthTokenScopes(richToken);
    assert.equal(inspection.isJwt, true);
    assert.equal(inspection.subject, 'qa-user');
    assert.equal(inspection.issuer, 'prismqa-auth');
    assert.deepEqual(inspection.audience, ['prismqa-api']);
    assert.equal(inspection.drift.hasDrift, true);
    assert.deepEqual(inspection.drift.onlyInMetadata, ['legacy:scope']);
    assert.ok(inspection.drift.onlyInJwt.includes('orders:write'));

    const codes = inspection.notices.map((n) => n.code);
    assert.ok(codes.includes('UNSIGNED_JWT'));
    assert.ok(codes.includes('SCOPE_DRIFT'));
    assert.ok(codes.includes('WILDCARD_SCOPE'));
    assert.ok(codes.includes('PRIVILEGED_SCOPE'));
  });

  it('validates exact, namespace wildcard, missing, and expired permissions accurately', () => {
    assert.equal(matchGrantedScope('sandbox:read', 'sandbox:read'), 'exact');
    assert.equal(matchGrantedScope('sandbox:orders:write', 'sandbox:*'), 'wildcard');
    assert.equal(matchGrantedScope('admin:users', 'sandbox:*'), null);
    assert.equal(matchGrantedScope('anything:here', '*'), 'wildcard');

    const wildcardToken: OAuthTokenEntry = {
      ...tokens[0],
      scope: 'sandbox:* orders:read',
      accessToken: makeSampleJwt(futureExp, { scope: 'sandbox:* orders:read' }),
    };

    const passRes = validateOAuthPermissions(wildcardToken, 'orders:read sandbox:write');
    assert.equal(passRes.effectiveStatus, 'pass');
    assert.equal(passRes.allGranted, true);
    assert.equal(passRes.grantedCount, 2);
    assert.equal(passRes.checks[0].matchType, 'exact');
    assert.equal(passRes.checks[1].matchType, 'wildcard');
    assert.equal(passRes.checks[1].matchedBy, 'sandbox:*');

    const failRes = validateOAuthPermissions(wildcardToken, 'orders:read admin:delete');
    assert.equal(failRes.effectiveStatus, 'fail');
    assert.equal(failRes.allGranted, false);
    assert.equal(failRes.missingCount, 1);
    assert.equal(failRes.checks[1].status, 'missing');

    const expiredToken: OAuthTokenEntry = {
      ...wildcardToken,
      accessToken: makeSampleJwt(pastExp, { scope: 'sandbox:* orders:read' }),
    };
    const expiredRes = validateOAuthPermissions(expiredToken, 'orders:read');
    assert.equal(expiredRes.allGranted, true);
    assert.equal(expiredRes.isExpired, true);
    assert.equal(expiredRes.effectiveStatus, 'expired');
  });
});

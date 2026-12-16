import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeJwtPreview,
  findMatchingOAuthToken,
  injectOAuthTokenHeader,
  isOAuthTokenExpired,
  maskOAuthToken,
  redactAuthorizationHeaders,
} from './oauth';
import type { OAuthTokenEntry } from './types';

function makeSampleJwt(expEpochSec: number): string {
  const b64url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: 'qa-user', scope: 'read write', exp: expEpochSec })}.sig1234`;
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
});

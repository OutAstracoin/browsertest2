import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyProxyHeaderRules,
  isSensitiveHeaderName,
  maskHeaderValue,
  matchesProxyHeaderRule,
  sanitizeProxyHeaderRules,
  validateProxyHeaderRule,
} from './proxyHeaders';
import type { ProxyHeaderRule } from './types';

test('validateProxyHeaderRule rejects CRLF injection, invalid header names, and forbidden hop-by-hop headers', () => {
  assert.equal(validateProxyHeaderRule({ name: 'X-QA-Trace', value: 'run-42', scope: 'all' }).valid, true);

  assert.equal(validateProxyHeaderRule({ name: 'Host', value: 'evil.test', scope: 'all' }).valid, false);
  assert.equal(validateProxyHeaderRule({ name: 'Proxy-Authorization', value: 'Basic fixture', scope: 'all' }).valid, false);
  assert.equal(validateProxyHeaderRule({ name: 'X-Example', value: 'bad\u0007value', scope: 'all' }).valid, false);
  assert.equal(validateProxyHeaderRule({ name: 'Content-Length', value: '0', scope: 'all' }).valid, false);
  assert.equal(validateProxyHeaderRule({ name: 'Transfer-Encoding', value: 'chunked', scope: 'all' }).valid, false);
  assert.equal(validateProxyHeaderRule({ name: 'X Bad Name', value: '1', scope: 'all' }).valid, false);
  assert.equal(validateProxyHeaderRule({ name: 'X-Header', value: 'ok\r\nX-Smuggled: 1', scope: 'all' }).valid, false);
  assert.equal(validateProxyHeaderRule({ name: 'X-Header', value: 'ok', scope: 'domain', domainPattern: '' }).valid, false);

  const normalized = validateProxyHeaderRule({
    name: 'X-Staging',
    value: 'true',
    scope: 'domain',
    domainPattern: 'https://API.Example.com/v1/items, *.staging.dev',
  });
  assert.equal(normalized.valid, true);
  assert.equal(normalized.normalizedDomainPattern, 'api.example.com, *.staging.dev');
});

test('matchesProxyHeaderRule evaluates all-requests, exact domain, port-scoped, and wildcard subdomain patterns accurately', () => {
  const base: Omit<ProxyHeaderRule, 'scope' | 'domainPattern'> = {
    id: 'r1',
    name: 'X-Test',
    value: '1',
    enabled: true,
    overwrite: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  assert.equal(matchesProxyHeaderRule('https://anything.test/a', { ...base, scope: 'all', domainPattern: '' }), true);
  assert.equal(matchesProxyHeaderRule('https://api.example.com/v1', { ...base, scope: 'domain', domainPattern: 'api.example.com' }), true);
  assert.equal(matchesProxyHeaderRule('https://other.example.com/v1', { ...base, scope: 'domain', domainPattern: 'api.example.com' }), false);

  // Wildcard subdomain matches subdomains only and does not falsely match suffix-colliding hosts
  const wildcardRule: ProxyHeaderRule = { ...base, scope: 'domain', domainPattern: '*.example.com' };
  assert.equal(matchesProxyHeaderRule('https://api.example.com/x', wildcardRule), true);
  assert.equal(matchesProxyHeaderRule('https://a.b.example.com/x', wildcardRule), true);
  assert.equal(matchesProxyHeaderRule('https://evil-example.com/x', wildcardRule), false);
  assert.equal(matchesProxyHeaderRule('https://example.com/x', wildcardRule), false);

  // Host:port matching
  const portRule: ProxyHeaderRule = { ...base, scope: 'domain', domainPattern: '127.0.0.1:3000' };
  assert.equal(matchesProxyHeaderRule('http://127.0.0.1:3000/sandbox/shop', portRule), true);
  assert.equal(matchesProxyHeaderRule('http://127.0.0.1:4000/sandbox/shop', portRule), false);
});

test('applyProxyHeaderRules applies global rules first, domain overrides second, and respects overwrite=false', () => {
  const rules: ProxyHeaderRule[] = [
    {
      id: 'r-domain',
      name: 'X-Env',
      value: 'staging-override',
      scope: 'domain',
      domainPattern: 'api.example.com',
      enabled: true,
      overwrite: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'r-global',
      name: 'X-Env',
      value: 'global-default',
      scope: 'all',
      domainPattern: '',
      enabled: true,
      overwrite: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'r-no-overwrite',
      name: 'Accept-Language',
      value: 'fr-FR',
      scope: 'all',
      domainPattern: '',
      enabled: true,
      overwrite: false,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'r-disabled',
      name: 'X-Disabled',
      value: 'nope',
      scope: 'all',
      domainPattern: '',
      enabled: false,
      overwrite: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  // Domain-scoped override beats global default, while overwrite=false keeps existing Accept-Language
  const outApi = applyProxyHeaderRules(
    'https://api.example.com/data',
    { 'accept-language': 'en-US', 'x-env': 'client-orig' },
    rules,
  );
  assert.equal(outApi.headers['X-Env'], 'staging-override');
  assert.equal(outApi.headers['x-env'], undefined);
  assert.equal(outApi.headers['accept-language'], 'en-US');
  assert.equal(outApi.headers['Accept-Language'], undefined);
  assert.equal(outApi.headers['X-Disabled'], undefined);

  // Other domain gets global default and Accept-Language injected when absent
  const outOther = applyProxyHeaderRules('https://other.test/data', {}, rules);
  assert.equal(outOther.headers['X-Env'], 'global-default');
  assert.equal(outOther.headers['Accept-Language'], 'fr-FR');
});

test('sanitizeProxyHeaderRules filters invalid entries and sensitive header detection masks secrets', () => {
  const sanitized = sanitizeProxyHeaderRules([
    { id: 'ok', name: 'X-Custom', value: 'abc', scope: 'all', enabled: true, overwrite: true },
    { id: 'bad', name: 'Host', value: 'attacker.com', scope: 'all', enabled: true, overwrite: true },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, 'ok');

  assert.equal(isSensitiveHeaderName('Authorization'), true);
  assert.equal(isSensitiveHeaderName('X-API-Key'), true);
  assert.equal(isSensitiveHeaderName('X-QA-Trace'), false);
  assert.equal(maskHeaderValue('Bearer secret12345'), 'Bea••••••45');
});

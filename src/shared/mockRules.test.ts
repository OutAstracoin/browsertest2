import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampMockDelayMs,
  clampMockStatusCode,
  formatMockHeadersText,
  matchesMockUrl,
  matchMockRule,
  normalizeMockResponseHeaders,
  parseMockHeadersText,
  validateMockRulePattern,
} from './mockRules';
import type { MockRule } from './types';

function makeRule(overrides: Partial<MockRule> = {}): MockRule {
  return {
    id: 'rule-1',
    name: 'Test Rule',
    enabled: true,
    method: 'GET',
    matchType: 'contains',
    urlPattern: '/api/sandbox/catalog',
    statusCode: 503,
    responseHeaders: { 'Content-Type': 'application/json' },
    responseBody: '{"ok":false}',
    delayMs: 0,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('validateMockRulePattern rejects empty and malformed regex patterns', () => {
  assert.equal(validateMockRulePattern('contains', '   ').valid, false);
  assert.equal(validateMockRulePattern('regex', '[unclosed').valid, false);
  assert.equal(validateMockRulePattern('regex', '^https?://.*/api/v[12]/users$').valid, true);
});

test('matchesMockUrl evaluates contains, wildcard, and regex modes cleanly', () => {
  assert.equal(matchesMockUrl('http://127.0.0.1:3000/api/sandbox/catalog?x=1', 'contains', 'sandbox/catalog'), true);
  assert.equal(matchesMockUrl('http://127.0.0.1:3000/api/sandbox/catalog?x=1', 'wildcard', '*/api/*/catalog*'), true);
  assert.equal(matchesMockUrl('https://api.example.com/v2/items/42', 'wildcard', 'https://api.example.com/v?/items/*'), true);
  assert.equal(matchesMockUrl('https://api.example.com/v2/items/42', 'regex', '/v\\d+/items/\\d+$'), true);
  assert.equal(matchesMockUrl('https://api.example.com/v2/orders', 'regex', '/v\\d+/items/\\d+$'), false);
});

test('matchMockRule honors enabled flag, HTTP method, and first-match order', () => {
  const rules: MockRule[] = [
    makeRule({ id: 'disabled', enabled: false, urlPattern: '/api/sandbox/catalog', statusCode: 400 }),
    makeRule({ id: 'post-only', enabled: true, method: 'POST', urlPattern: '/api/sandbox/catalog', statusCode: 201 }),
    makeRule({ id: 'get-match', enabled: true, method: 'GET', urlPattern: '/api/sandbox/catalog', statusCode: 503 }),
    makeRule({ id: 'all-fallback', enabled: true, method: 'ALL', urlPattern: '/api/sandbox/', statusCode: 418 }),
  ];

  const matchedGet = matchMockRule('http://127.0.0.1:3000/api/sandbox/catalog', 'GET', rules);
  assert.equal(matchedGet?.id, 'get-match');

  const matchedPost = matchMockRule('http://127.0.0.1:3000/api/sandbox/catalog', 'post', rules);
  assert.equal(matchedPost?.id, 'post-only');

  const matchedOther = matchMockRule('http://127.0.0.1:3000/api/sandbox/echo-headers', 'DELETE', rules);
  assert.equal(matchedOther?.id, 'all-fallback');
});

test('clamp helpers and header parsers sanitize out-of-range inputs', () => {
  assert.equal(clampMockStatusCode(99), 200);
  assert.equal(clampMockStatusCode(650), 200);
  assert.equal(clampMockStatusCode('429'), 429);

  assert.equal(clampMockDelayMs(-20), 0);
  assert.equal(clampMockDelayMs(45000), 10000);
  assert.equal(clampMockDelayMs(150), 150);

  const parsed = parseMockHeadersText('Content-Type: application/json\nX-Test-Header: a:b:c\n\nMalformedLineWithoutColon');
  assert.deepEqual(parsed, {
    'Content-Type': 'application/json',
    'X-Test-Header': 'a:b:c',
  });
  assert.equal(formatMockHeadersText(parsed), 'Content-Type: application/json\nX-Test-Header: a:b:c');

  const normalized = normalizeMockResponseHeaders({ 'X-Custom': 'yes' });
  assert.equal(normalized['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(normalized['X-Prism-Mocked'], 'true');
});

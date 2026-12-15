import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultInterceptorConfig } from './defaults';
import { formatHeadersMapToText, parseHeadersTextToMap, shouldInterceptRequest } from './interceptor';

test('createDefaultInterceptorConfig is disabled by default', () => {
  const cfg = createDefaultInterceptorConfig();
  assert.equal(cfg.enabled, false);
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/sandbox/shop', 'GET', cfg), false);
});

test('shouldInterceptRequest respects enabled flag, HTTP(S) filter, methods, and URL pattern', () => {
  const enabledAll = {
    enabled: true,
    urlPattern: '',
    methods: ['GET', 'POST'],
  };
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/api/sandbox/catalog', 'GET', enabledAll), true);
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/api/sandbox/catalog', 'DELETE', enabledAll), false);
  assert.equal(shouldInterceptRequest('data:text/plain,hi', 'GET', enabledAll), false);

  const filtered = {
    enabled: true,
    urlPattern: '/api/sandbox/*',
    methods: [],
  };
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/api/sandbox/checkout', 'POST', filtered), true);
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/sandbox/shop', 'GET', filtered), false);
});

test('formatHeadersMapToText and parseHeadersTextToMap roundtrip headers cleanly', () => {
  const text = formatHeadersMapToText({
    Accept: 'application/json',
    'X-Custom-Token': 'abc:123',
  });
  const parsed = parseHeadersTextToMap(`${text}\n\n  #malformed\nX-Empty: `);
  assert.deepEqual(parsed, {
    Accept: 'application/json',
    'X-Custom-Token': 'abc:123',
    'X-Empty': '',
  });
});

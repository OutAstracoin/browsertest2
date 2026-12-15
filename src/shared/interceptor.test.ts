import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultInterceptorConfig } from './defaults';
import {
  buildCdpContinueParams,
  buildCdpFulfillParams,
  formatHeadersMapToText,
  hasInterceptEdits,
  normalizeInterceptorConfig,
  parseHeadersTextToMap,
  shouldInterceptRequest,
  validateInterceptorResolution,
} from './interceptor';
import type { InterceptedRequest } from './types';

const SAMPLE_ITEM: InterceptedRequest = {
  requestId: 'req-1',
  tabId: 'tab-1',
  timestamp: '2026-12-14T00:00:00.000Z',
  method: 'POST',
  url: 'http://127.0.0.1:3000/api/sandbox/checkout',
  resourceType: 'Fetch',
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
  postData: '{"item":"probe"}',
};

test('createDefaultInterceptorConfig is disabled by default', () => {
  const cfg = createDefaultInterceptorConfig();
  assert.equal(cfg.enabled, false);
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/sandbox/shop', 'GET', cfg), false);
});

test('normalizeInterceptorConfig trims patterns, deduplicates methods, and keeps valid resourceTypes', () => {
  const normalized = normalizeInterceptorConfig({
    enabled: true,
    urlPattern: '  /api/sandbox/*  ',
    methods: ['get', 'POST', 'get', 'BAD METHOD!'],
    resourceTypes: ['XHR', 'Fetch', 'xhr', ''],
  });
  assert.equal(normalized.enabled, true);
  assert.equal(normalized.urlPattern, '/api/sandbox/*');
  assert.deepEqual(normalized.methods, ['GET', 'POST']);
  assert.deepEqual(normalized.resourceTypes, ['XHR', 'Fetch']);
});

test('shouldInterceptRequest respects enabled flag, HTTP(S) filter, methods, resourceType, and wildcard pattern', () => {
  const enabledAll = {
    enabled: true,
    urlPattern: '',
    methods: ['GET', 'POST'],
    resourceTypes: ['XHR', 'Fetch'],
  };
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/api/sandbox/catalog', 'GET', enabledAll, 'Fetch'), true);
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/api/sandbox/catalog', 'GET', enabledAll, 'Image'), false);
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/api/sandbox/catalog', 'DELETE', enabledAll, 'Fetch'), false);
  assert.equal(shouldInterceptRequest('data:text/plain,hi', 'GET', enabledAll, 'Fetch'), false);

  const filtered = {
    enabled: true,
    urlPattern: '/api/****/checkout',
    methods: [],
  };
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/api/sandbox/checkout', 'POST', filtered), true);
  assert.equal(shouldInterceptRequest('http://127.0.0.1:3000/sandbox/shop', 'GET', filtered), false);
});

test('formatHeadersMapToText and parseHeadersTextToMap roundtrip headers and strip CRLF / invalid names', () => {
  const text = formatHeadersMapToText({
    Accept: 'application/json',
    'X-Custom-Token': 'abc:123',
  });
  const parsed = parseHeadersTextToMap(`${text}\n\n  #malformed\nBad Header: nope\nX-Empty: `);
  assert.deepEqual(parsed, {
    Accept: 'application/json',
    'X-Custom-Token': 'abc:123',
    'X-Empty': '',
  });
});

test('validateInterceptorResolution blocks unsafe URL schemes, invalid methods, and out-of-range mock statuses', () => {
  const badScheme = validateInterceptorResolution({
    action: 'forward',
    url: 'file:///etc/passwd',
  });
  assert.equal(badScheme.ok, false);

  const badJsScheme = validateInterceptorResolution({
    action: 'forward',
    url: 'javascript:alert(1)',
  });
  assert.equal(badJsScheme.ok, false);

  const badMethod = validateInterceptorResolution({
    action: 'forward',
    method: 'GET / HTTP/1.1',
  });
  assert.equal(badMethod.ok, false);

  const badStatus = validateInterceptorResolution({
    action: 'mock',
    mockStatus: 999,
  });
  assert.equal(badStatus.ok, false);

  const validMock = validateInterceptorResolution({
    action: 'mock',
    mockStatus: 201,
    mockHeaders: { 'Content-Type': 'application/json\r\nX-Injected: 1', 'X-Trace': 'ok' },
    mockBody: '{"created":true}',
  });
  assert.equal(validMock.ok, true);
  if (validMock.ok) {
    assert.equal(validMock.value.mockStatus, 201);
    assert.equal(validMock.value.mockHeaders?.['Content-Type'], 'application/json X-Injected: 1');
    assert.equal(validMock.value.mockHeaders?.['X-Trace'], 'ok');
  }
});

test('buildCdpContinueParams and buildCdpFulfillParams encode payloads and omit GET/HEAD bodies', () => {
  const postContinue = buildCdpContinueParams(SAMPLE_ITEM, {
    action: 'forward',
    method: 'POST',
    url: 'http://127.0.0.1:3000/api/sandbox/checkout?v=2',
    headers: { 'X-Edited': 'yes' },
    postData: '{"item":"updated"}',
  });
  assert.equal(postContinue.requestId, 'req-1');
  assert.equal(postContinue.method, undefined); // unchanged from POST
  assert.equal(postContinue.url, 'http://127.0.0.1:3000/api/sandbox/checkout?v=2');
  assert.equal(
    Buffer.from(String(postContinue.postData), 'base64').toString('utf8'),
    '{"item":"updated"}',
  );

  const getContinue = buildCdpContinueParams(SAMPLE_ITEM, {
    action: 'forward',
    method: 'GET',
    postData: 'ignored',
  });
  assert.equal(getContinue.method, 'GET');
  assert.equal(getContinue.postData, undefined);

  const fulfill = buildCdpFulfillParams('req-1', {
    action: 'mock',
    mockStatus: 418,
    mockHeaders: { 'Content-Type': 'text/plain', 'X-Teapot': 'true' },
    mockBody: 'short and stout',
  });
  assert.equal(fulfill.responseCode, 418);
  assert.equal(Buffer.from(String(fulfill.body), 'base64').toString('utf8'), 'short and stout');
  assert.deepEqual(fulfill.responseHeaders, [
    { name: 'Content-Type', value: 'text/plain' },
    { name: 'X-Teapot', value: 'true' },
  ]);
});

test('hasInterceptEdits detects modifications cleanly', () => {
  const unmodified = {
    method: SAMPLE_ITEM.method,
    url: SAMPLE_ITEM.url,
    headersText: formatHeadersMapToText(SAMPLE_ITEM.headers),
    body: SAMPLE_ITEM.postData || '',
  };
  assert.equal(hasInterceptEdits(SAMPLE_ITEM, unmodified), false);
  assert.equal(hasInterceptEdits(SAMPLE_ITEM, { ...unmodified, url: `${SAMPLE_ITEM.url}?a=1` }), true);
  assert.equal(hasInterceptEdits(SAMPLE_ITEM, { ...unmodified, method: 'PUT' }), true);
});

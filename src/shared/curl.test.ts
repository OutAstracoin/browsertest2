import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCurlBashCommand,
  escapeBashSingleQuoted,
  interceptedRequestToCurlBash,
  networkEntryToCurlBash,
} from './curl';
import type { InterceptedRequest, NetworkLogEntry } from './types';

test('escapeBashSingleQuoted escapes single quotes and preserves special shell characters literally', () => {
  assert.equal(escapeBashSingleQuoted("it's $HOME `uname`"), `'it'\\''s $HOME \`uname\`'`);
  assert.equal(escapeBashSingleQuoted(''), `''`);
});

test('buildCurlBashCommand generates multi-line bash cURL without hop-by-hop headers', () => {
  const cmd = buildCurlBashCommand({
    method: 'POST',
    url: "https://api.example.com/v1/items?tag='qa'",
    headers: {
      Host: 'api.example.com',
      'Content-Length': '42',
      Connection: 'keep-alive',
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok$123',
    },
    body: '{"name":"O\'Brien","qty":2}',
  });

  assert.match(cmd, /^curl -X 'POST' 'https:\/\/api\.example\.com\/v1\/items\?tag='\\''qa'\\''' \\/m);
  assert.ok(!cmd.includes('Content-Length'));
  assert.ok(!cmd.includes('Host:'));
  assert.ok(cmd.includes(`  -H 'Content-Type: application/json' \\`));
  assert.ok(cmd.includes(`  -H 'Authorization: Bearer tok$123' \\`));
  assert.ok(cmd.includes(`  --data-raw '{"name":"O'\\''Brien","qty":2}'`));
});

test('networkEntryToCurlBash handles GET without body and CONNECT fallback cleanly', () => {
  const getEntry: NetworkLogEntry = {
    id: 'n1',
    timestamp: new Date().toISOString(),
    method: 'GET',
    url: 'http://127.0.0.1:3000/api/sandbox/catalog',
    host: '127.0.0.1:3000',
    path: '/api/sandbox/catalog',
    status: 200,
    statusText: 'OK',
    type: 'http',
    source: 'proxy',
    route: 'Middleman Direct',
    durationMs: 12,
    sizeBytes: 120,
    requestHeaders: { Accept: 'application/json' },
    responseHeaders: {},
    requestBody: 'ignored-on-get',
  };
  const getCurl = networkEntryToCurlBash(getEntry);
  assert.ok(getCurl.includes(`curl -X 'GET' 'http://127.0.0.1:3000/api/sandbox/catalog'`));
  assert.ok(!getCurl.includes('--data-raw'));

  const connectCurl = networkEntryToCurlBash({ ...getEntry, method: 'CONNECT', url: 'https://example.com:443' });
  assert.ok(connectCurl.startsWith('# Captured as HTTPS CONNECT tunnel'));
  assert.ok(connectCurl.includes(`curl -X GET 'https://example.com:443'`));
});

test('interceptedRequestToCurlBash builds bash cURL from paused request payload', () => {
  const paused: InterceptedRequest = {
    requestId: 'req-1',
    tabId: 'tab-1',
    timestamp: new Date().toISOString(),
    method: 'PUT',
    url: 'http://127.0.0.1:3000/api/sandbox/cart',
    resourceType: 'XHR',
    headers: { 'X-QA': '1' },
    postData: '{"sku":"probe"}',
  };
  const cmd = interceptedRequestToCurlBash(paused);
  assert.ok(cmd.includes(`curl -X 'PUT' 'http://127.0.0.1:3000/api/sandbox/cart'`));
  assert.ok(cmd.includes(`--data-raw '{"sku":"probe"}'`));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { compareNetworkEntries, formatHttpComparisonMarkdown } from './httpCompare';
import type { NetworkLogEntry } from './types';

function makeNetEntry(overrides: Partial<NetworkLogEntry> = {}): NetworkLogEntry {
  return {
    id: 'n1',
    timestamp: '2026-12-14T12:00:00.000Z',
    method: 'POST',
    url: 'https://api.example.com/v1/orders?currency=USD&dryRun=0',
    host: 'api.example.com',
    path: '/v1/orders?currency=USD&dryRun=0',
    status: 200,
    statusText: 'OK',
    type: 'xhr',
    source: 'proxy',
    route: 'Direct',
    durationMs: 80,
    sizeBytes: 180,
    requestHeaders: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer super-secret-token-9999',
      'X-Env': 'baseline',
    },
    responseHeaders: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
    requestBody: '{"sku":"PRB-01","qty":1}',
    responseBodySnippet: '{"ok":true,"orderId":"101"}',
    ...overrides,
  };
}

test('compares query params, headers (case-insensitively with redaction), latency, and JSON bodies', () => {
  const a = makeNetEntry({ id: 'a' });
  const b = makeNetEntry({
    id: 'b',
    url: 'https://api.example.com/v1/orders?currency=EUR&debug=1',
    status: 500,
    statusText: 'Internal Server Error',
    durationMs: 240,
    sizeBytes: 95,
    requestHeaders: {
      'content-type': 'application/json',
      authorization: 'Bearer different-secret-token-1234',
      'X-Env': 'canary',
    },
    responseHeaders: {
      'Content-Type': 'application/json',
      'X-Trace': 'err-77',
    },
    requestBody: '{"sku":"PRB-01","qty":2}',
    responseBodySnippet: '{"ok":false,"error":"Inventory timeout"}',
  });

  const diff = compareNetworkEntries(a, b);
  assert.equal(diff.statusChanged, true);
  assert.equal(diff.statusRegression, true);
  assert.equal(diff.latencyDeltaMs, 160);
  assert.equal(diff.latencyPctChange, 200);
  assert.equal(diff.sizeDeltaBytes, -85);

  const authRow = diff.requestHeaders.find((r) => r.key.toLowerCase() === 'authorization');
  assert.ok(authRow);
  assert.equal(authRow.status, 'changed');
  assert.ok(!JSON.stringify(authRow).includes('super-secret-token'));
  assert.ok(!JSON.stringify(authRow).includes('different-secret-token'));

  assert.equal(diff.counts.queryDiffs, 3); // currency changed, dryRun removed, debug added
  assert.equal(diff.counts.resHeaderDiffs, 2); // Cache-Control removed, X-Trace added
  assert.equal(diff.requestBody.changed, true);
  assert.equal(diff.responseBody.changed, true);
  assert.ok(diff.responseBody.diffLines.some((l) => l.type === 'added' && l.text.includes('Inventory timeout')));

  const md = formatHttpComparisonMarkdown(diff);
  assert.ok(md.includes('Side-by-Side HTTP Comparison Report'));
  assert.ok(md.includes('+160ms'));
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMultiRequestShellScript, buildPostmanCollection } from './requestExport';
import type { NetworkLogEntry } from './types';

describe('Postman & Shell Script exporters', () => {
  const sampleEntries: NetworkLogEntry[] = [
    {
      id: 'req-1',
      timestamp: '2026-12-14T10:00:00.000Z',
      method: 'GET',
      url: 'http://127.0.0.1:3000/api/sandbox/catalog?category=probes',
      host: '127.0.0.1:3000',
      path: '/api/sandbox/catalog?category=probes',
      status: 200,
      statusText: 'OK',
      type: 'xhr',
      source: 'proxy',
      route: 'Direct',
      durationMs: 14,
      sizeBytes: 512,
      requestHeaders: {
        Accept: 'application/json',
        Authorization: 'Bearer super-secret-token-4321',
        Host: '127.0.0.1:3000',
      },
      responseHeaders: { 'content-type': 'application/json' },
    },
    {
      id: 'req-2',
      timestamp: '2026-12-14T10:00:05.000Z',
      method: 'POST',
      url: 'http://127.0.0.1:3000/api/sandbox/cart',
      host: '127.0.0.1:3000',
      path: '/api/sandbox/cart',
      status: 201,
      statusText: 'Created',
      type: 'xhr',
      source: 'proxy',
      route: 'Direct',
      durationMs: 22,
      sizeBytes: 128,
      requestHeaders: {
        'Content-Type': 'application/json',
      },
      responseHeaders: { 'content-type': 'application/json' },
      requestBody: JSON.stringify({ sku: 'pro-probe', qty: 1 }),
    },
  ];

  it('builds a valid Postman Collection v2.1 JSON structure with parsed URLs, bodies, and redacted secrets', () => {
    const col = buildPostmanCollection(sampleEntries, 'QA Test Run');
    assert.equal(col.info.name, 'QA Test Run');
    assert.equal(col.info.schema, 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
    assert.equal(col.item.length, 2);

    const first = col.item[0];
    assert.equal(first.request.method, 'GET');
    assert.equal(first.request.url.protocol, 'http');
    assert.deepEqual(first.request.url.query, [{ key: 'category', value: 'probes' }]);
    assert.equal(first.request.header.some((h) => h.key.toLowerCase() === 'host'), false);
    const authHeader = first.request.header.find((h) => h.key === 'Authorization');
    assert.equal(authHeader?.value, '[REDACTED Bearer ***4321]');

    const second = col.item[1];
    assert.equal(second.request.method, 'POST');
    assert.equal(second.request.body?.mode, 'raw');
    assert.equal(second.request.body?.options.raw.language, 'json');
    assert.ok(second.request.body?.raw.includes('pro-probe'));
  });

  it('builds a multi-request bash shell script with safe quoting and redacted secrets', () => {
    const script = buildMultiRequestShellScript(sampleEntries, { title: 'Sandbox Suite' });
    assert.ok(script.startsWith('#!/usr/bin/env bash'));
    assert.ok(script.includes('set -euo pipefail'));
    assert.ok(script.includes('curl -X \'GET\''));
    assert.ok(script.includes('curl -X \'POST\''));
    assert.ok(script.includes('--data-raw'));
    assert.equal(script.includes('super-secret-token-4321'), false);
    assert.ok(script.includes('[REDACTED Bearer ***4321]'));
  });
});

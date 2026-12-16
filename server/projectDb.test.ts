import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjectDatabaseEngine } from './projectDb';
import { formatFtsQuery, safeParseJson, serializeHeadersForIndex } from './projectDbSchema';

describe('ProjectDatabaseEngine single-file SQLite & FTS5 indexing', () => {
  it('persists HTTP transactions, WS frames, site map, and annotations with sub-second FTS5 search', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-projdb-'));
    const db = new ProjectDatabaseEngine(tmpDir);
    try {
      db.enqueueHttpTransaction({
        id: 'tx-1',
        timestamp: '2026-04-01T10:00:00.000Z',
        method: 'GET',
        url: 'https://shop.example.test/api/catalog?category=probes',
        host: 'shop.example.test',
        path: '/api/catalog?category=probes',
        status: 200,
        statusText: 'OK',
        protocol: 'h2',
        type: 'http',
        source: 'proxy',
        route: 'Middleman MITM',
        durationMs: 24,
        sizeBytes: 512,
        requestHeaders: { 'x-trace-id': 'alpha-99' },
        responseHeaders: { 'content-type': 'application/json; charset=utf-8' },
        responseBodySnippet: '{"sku":"PRO-PROBE-9","price":199}',
        mitmInspected: true,
      });

      db.enqueueHttpTransaction({
        id: 'tx-2',
        timestamp: '2026-04-01T10:01:00.000Z',
        method: 'POST',
        url: 'https://shop.example.test/api/checkout',
        host: 'shop.example.test',
        path: '/api/checkout',
        status: 500,
        statusText: 'Internal Server Error',
        protocol: 'http/1.1',
        type: 'http',
        source: 'proxy',
        route: 'Middleman Direct',
        durationMs: 85,
        sizeBytes: 128,
        requestHeaders: { 'content-type': 'application/json' },
        responseHeaders: { 'content-type': 'application/json' },
        requestBody: '{"cartId":"c-100"}',
        responseBodySnippet: '{"error":"payment gateway timeout"}',
      });

      db.enqueueWsFrame({
        id: 'ws-1',
        connectionId: 'conn-1',
        timestamp: '2026-04-01T10:02:00.000Z',
        direction: 'received',
        url: 'wss://shop.example.test/ws-echo',
        opcode: 1,
        format: 'text',
        payloadText: '{"type":"welcome"}',
        byteLength: 18,
      });

      db.flushPendingSync();

      // FTS5 search across response body & headers
      const bodySearch = db.searchTransactions({ q: 'PRO-PROBE-9' });
      assert.equal(bodySearch.totalMatched, 1);
      assert.equal(bodySearch.items[0].id, 'tx-1');
      assert.equal(bodySearch.items[0].protocol, 'h2');
      assert.ok(bodySearch.queryTimeMs < 500);

      const headerSearch = db.searchTransactions({ q: 'alpha-99' });
      assert.equal(headerSearch.totalMatched, 1);
      assert.equal(headerSearch.items[0].id, 'tx-1');

      // Status group & method filter
      const errSearch = db.searchTransactions({ statusGroup: '5xx', method: 'POST' });
      assert.equal(errSearch.totalMatched, 1);
      assert.equal(errSearch.items[0].id, 'tx-2');

      // Site map aggregation
      const sitemap = db.getSiteMap();
      assert.equal(sitemap.length, 2);
      assert.ok(sitemap.some((n) => n.host === 'shop.example.test' && n.path === '/api/catalog'));

      // Annotation CRUD & annotatedOnly filter
      const ann = db.upsertAnnotation({
        targetType: 'http',
        targetId: 'tx-2',
        label: 'Investigate 500',
        color: 'red',
        note: 'Checkout timeout under load',
      });
      assert.equal(ann.label, 'Investigate 500');
      const annotatedSearch = db.searchTransactions({ annotatedOnly: true });
      assert.equal(annotatedSearch.totalMatched, 1);
      assert.equal(annotatedSearch.items[0].annotation?.note, 'Checkout timeout under load');

      // Stats & portable single-file verification
      const stats = db.getStats();
      assert.equal(stats.httpTransactionCount, 2);
      assert.equal(stats.wsFrameCount, 1);
      assert.equal(stats.siteMapNodeCount, 2);
      assert.equal(stats.annotationCount, 1);
      assert.ok(stats.dbSizeBytes > 0);

      const filePath = db.preparePortableSnapshot();
      assert.ok(fs.existsSync(filePath));
      const header = fs.readFileSync(filePath).subarray(0, 16).toString('utf8');
      assert.ok(header.startsWith('SQLite format 3'));
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('sanitizes FTS5 queries, serializes headers, and parses stored JSON safely', () => {
    assert.equal(formatFtsQuery('   '), null);
    assert.equal(formatFtsQuery('Bearer "token" /api/v1'), '"Bearer"* AND "token"* AND "/api/v1"*');
    assert.equal(
      serializeHeadersForIndex({ Accept: 'application/json', 'X-Env': 'qa' }),
      'Accept: application/json\nX-Env: qa',
    );
    assert.deepEqual(safeParseJson<Record<string, string>>('{"a":"1"}', {}), { a: '1' });
    assert.deepEqual(safeParseJson<string[]>('{invalid json', ['fallback']), ['fallback']);
  });
});

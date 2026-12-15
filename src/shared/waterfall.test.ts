import assert from 'node:assert/strict';
import test from 'node:test';
import type { NetworkLogEntry } from './types';
import { buildNetworkWaterfallData } from './waterfall';

function makeEntry(id: string, path: string, timestamp: string, durationMs: number, status = 200): NetworkLogEntry {
  return {
    id,
    timestamp,
    method: 'GET',
    url: `http://127.0.0.1:3000${path}`,
    host: '127.0.0.1:3000',
    path,
    status,
    statusText: 'OK',
    type: 'xhr',
    source: 'proxy',
    route: 'Direct',
    durationMs,
    sizeBytes: 120,
    requestHeaders: {},
    responseHeaders: {},
  };
}

test('orders waterfall bars chronologically, computes relative offsets, and highlights slowest bottleneck', () => {
  const base = Date.UTC(2026, 11, 14, 12, 0, 0);
  const logs: NetworkLogEntry[] = [
    // Intentionally newest-first input (like InspectorPanel state)
    makeEntry('n3', '/api/sandbox/checkout', new Date(base + 1150).toISOString(), 450, 200),
    makeEntry('n2', '/api/sandbox/catalog', new Date(base + 420).toISOString(), 180, 200),
    makeEntry('n1', '/sandbox/shop', new Date(base + 50).toISOString(), 50, 200),
  ];

  const wf = buildNetworkWaterfallData(logs);
  assert.equal(wf.bars.length, 3);
  assert.equal(wf.bars[0].id, 'n1');
  assert.equal(wf.bars[0].offsetMs, 0);
  assert.equal(wf.bars[0].durationMs, 50);
  assert.equal(wf.bars[0].tier, 'fast');

  assert.equal(wf.bars[1].id, 'n2');
  assert.equal(wf.bars[1].offsetMs, 240);
  assert.equal(wf.bars[1].durationMs, 180);
  assert.equal(wf.bars[1].tier, 'moderate');

  assert.equal(wf.bars[2].id, 'n3');
  assert.equal(wf.bars[2].offsetMs, 700);
  assert.equal(wf.bars[2].durationMs, 450);
  assert.equal(wf.bars[2].tier, 'slow');

  assert.equal(wf.summary.totalSpanMs, 1150);
  assert.equal(wf.summary.slowCount, 1);
  assert.equal(wf.summary.slowestBar?.id, 'n3');
  assert.equal(wf.summary.topBottlenecks[0].id, 'n3');
});

test('classifies 4xx/5xx or blocked requests as error tier and omits CONNECT tunnels', () => {
  const base = Date.UTC(2026, 11, 14, 12, 0, 0);
  const wf = buildNetworkWaterfallData([
    { ...makeEntry('c1', '/', new Date(base + 100).toISOString(), 15), method: 'CONNECT' },
    makeEntry('e1', '/api/fail', new Date(base + 300).toISOString(), 120, 503),
  ]);

  assert.equal(wf.bars.length, 1);
  assert.equal(wf.bars[0].tier, 'error');
  assert.equal(wf.summary.errorCount, 1);
});

test('caps plotted bars cleanly to maxBars while summarizing full count', () => {
  const base = Date.UTC(2026, 11, 14, 12, 0, 0);
  const logs = Array.from({ length: 20 }, (_, i) =>
    makeEntry(`id-${i}`, `/api/item/${i}`, new Date(base + (i + 1) * 100).toISOString(), 25),
  );
  const wf = buildNetworkWaterfallData(logs, 8);
  assert.equal(wf.summary.totalRequests, 20);
  assert.equal(wf.summary.plottedRequests, 8);
  assert.equal(wf.bars[0].id, 'id-12');
  assert.equal(wf.bars[7].id, 'id-19');
});

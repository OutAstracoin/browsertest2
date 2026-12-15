import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampLoadTestConfig,
  computePercentile,
  networkLogsToReplayTargets,
  sanitizeReplayHeaders,
  summarizeLoadTestSamples,
  validateLoadTestTargetUrl,
} from './loadTest';
import type { LoadTestSample, NetworkLogEntry } from './types';

test('validateLoadTestTargetUrl allows sandbox and public HTTPS while blocking metadata, private IPs, and internal API routes', () => {
  assert.equal(validateLoadTestTargetUrl('http://127.0.0.1:3000/api/sandbox/rate-limited').valid, true);
  assert.equal(validateLoadTestTargetUrl('/api/sandbox/catalog', 'http://127.0.0.1:3000').valid, true);
  assert.equal(validateLoadTestTargetUrl('https://api.example.org/v1/items').valid, true);

  // Block internal workbench APIs and private/metadata hosts
  assert.equal(validateLoadTestTargetUrl('http://127.0.0.1:3000/api/vault/reset').valid, false);
  assert.equal(validateLoadTestTargetUrl('http://127.0.0.1:8080/admin').valid, false);
  assert.equal(validateLoadTestTargetUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateLoadTestTargetUrl('http://10.0.0.5/internal').valid, false);
  assert.equal(validateLoadTestTargetUrl('http://192.168.1.1/login').valid, false);
  assert.equal(validateLoadTestTargetUrl('javascript:alert(1)').valid, false);
});

test('clampLoadTestConfig bounds concurrency, total requests, timeout, and delay safely', () => {
  const clamped = clampLoadTestConfig({
    suiteName: '  Stress Burst  ',
    concurrency: 500,
    totalRequests: 99999,
    timeoutMs: 100,
    delayBetweenRequestsMs: -20,
    respectProfileHeaders: true,
    targets: [],
  });
  assert.equal(clamped.suiteName, 'Stress Burst');
  assert.equal(clamped.concurrency, 50);
  assert.equal(clamped.totalRequests, 1000);
  assert.equal(clamped.timeoutMs, 500);
  assert.equal(clamped.delayBetweenRequestsMs, 0);
});

test('networkLogsToReplayTargets extracts unique replayable requests and strips hop-by-hop headers', () => {
  const logs: NetworkLogEntry[] = [
    {
      id: '1',
      timestamp: '2026-12-12T00:00:00Z',
      method: 'CONNECT',
      url: 'https://127.0.0.1:3000',
      host: '127.0.0.1:3000',
      path: '/',
      status: 200,
      statusText: 'OK',
      type: 'connect',
      source: 'proxy',
      route: 'Tunnel',
      durationMs: 2,
      sizeBytes: 100,
      requestHeaders: {},
      responseHeaders: {},
    },
    {
      id: '2',
      timestamp: '2026-12-12T00:00:01Z',
      method: 'GET',
      url: 'http://127.0.0.1:3000/api/sandbox/catalog',
      host: '127.0.0.1:3000',
      path: '/api/sandbox/catalog',
      status: 200,
      statusText: 'OK',
      type: 'http',
      source: 'proxy',
      route: 'Direct',
      durationMs: 4,
      sizeBytes: 250,
      requestHeaders: {
        Host: '127.0.0.1:3000',
        Connection: 'keep-alive',
        'X-QA-Suite': 'prism-e2e',
      },
      responseHeaders: {},
    },
    {
      id: '3',
      timestamp: '2026-12-12T00:00:02Z',
      method: 'POST',
      url: 'http://127.0.0.1:3000/api/sandbox/login',
      host: '127.0.0.1:3000',
      path: '/api/sandbox/login',
      status: 200,
      statusText: 'OK',
      type: 'http',
      source: 'proxy',
      route: 'Direct',
      durationMs: 6,
      sizeBytes: 120,
      requestHeaders: { 'Content-Type': 'application/json', 'Content-Length': '24' },
      responseHeaders: {},
      requestBody: '{"email":"qa@prism.dev"}',
    },
  ];

  const targets = networkLogsToReplayTargets(logs);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].method, 'GET');
  assert.equal(targets[0].headers['X-QA-Suite'], 'prism-e2e');
  assert.equal(targets[0].headers['Host'], undefined);
  assert.equal(targets[1].method, 'POST');
  assert.equal(targets[1].body, '{"email":"qa@prism.dev"}');
  assert.equal(sanitizeReplayHeaders({ 'Proxy-Connection': 'keep-alive', Accept: '*/*' })['Proxy-Connection'], undefined);
});

test('summarizeLoadTestSamples computes percentiles, RPS, rate limits, and endpoint stats accurately', () => {
  const durations = [5, 10, 15, 20, 30, 40, 60, 80, 120, 300];
  assert.equal(computePercentile(durations, 50), 30);
  assert.equal(computePercentile(durations, 95), 300);

  const samples: LoadTestSample[] = durations.map((d, i) => ({
    seq: i + 1,
    timestamp: '2026-12-12T00:00:00Z',
    targetId: i % 2 === 0 ? 't1' : 't2',
    method: 'GET',
    url: i % 2 === 0 ? 'http://127.0.0.1:3000/api/sandbox/rate-limited' : 'http://127.0.0.1:3000/api/sandbox/catalog',
    status: i >= 7 ? 429 : 200,
    durationMs: d,
    sizeBytes: 128,
    rateLimited: i >= 7,
    retryAfter: i >= 7 ? '1' : undefined,
  }));

  const summary = summarizeLoadTestSamples({
    id: 'run-1',
    suiteName: 'Burst Test',
    status: 'completed',
    startedAt: '2026-12-12T00:00:00Z',
    endedAt: '2026-12-12T00:00:01Z',
    elapsedMs: 1000,
    concurrency: 5,
    plannedRequests: 10,
    samples,
  });

  assert.equal(summary.completedRequests, 10);
  assert.equal(summary.success2xx, 7);
  assert.equal(summary.rateLimited429, 3);
  assert.equal(summary.p50Ms, 30);
  assert.equal(summary.p95Ms, 300);
  assert.equal(summary.maxMs, 300);
  assert.equal(summary.requestsPerSec, 10);
  assert.equal(summary.statusCounts['200'], 7);
  assert.equal(summary.statusCounts['429'], 3);
  assert.equal(summary.endpointStats.length, 2);
});

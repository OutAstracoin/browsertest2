import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFuzzCases,
  evaluateFuzzResponse,
  networkLogToFuzzTarget,
  summarizeFuzzResults,
} from './apiFuzzer';
import type { NetworkLogEntry } from './types';

test('buildFuzzCases blocks internal/private metadata targets via SSRF validation', () => {
  const res = buildFuzzCases({
    targetName: 'Blocked',
    method: 'GET',
    targetUrl: 'http://169.254.169.254/latest/meta-data',
    headers: {},
    queryParamName: 'q',
    bodyFieldName: 'id',
    headerTargetName: 'X-Fuzz-Input',
    categories: ['sqli'],
    surfaces: ['query'],
    concurrency: 2,
    timeoutMs: 3000,
    maxCases: 20,
  });
  assert.equal(res.valid, false);
  assert.equal(res.cases.length, 0);
});

test('buildFuzzCases mutates query, JSON body, and headers across malformed, sqli, and boundary probes', () => {
  const res = buildFuzzCases({
    targetName: 'Sandbox Fuzz Target',
    method: 'POST',
    targetUrl: '/api/sandbox/fuzz-target?id=10',
    headers: { Accept: 'application/json' },
    baseBody: '{"id":"10","amount":5}',
    queryParamName: 'id',
    bodyFieldName: 'id',
    headerTargetName: 'X-Fuzz-Input',
    categories: ['malformed', 'sqli', 'boundary', 'custom'],
    surfaces: ['query', 'json-body', 'header'],
    customPayloads: ['CUSTOM_PROBE_1'],
    concurrency: 4,
    timeoutMs: 4000,
    maxCases: 40,
  });

  assert.equal(res.valid, true);
  assert.ok(res.cases.length > 10);
  const querySqli = res.cases.find((c) => c.surface === 'query' && c.category === 'sqli');
  assert.ok(querySqli);
  assert.ok(querySqli.url.includes('id='));

  const malformedBody = res.cases.find((c) => c.surface === 'json-body' && c.rawBodyOverride);
  assert.ok(malformedBody);
  assert.equal(malformedBody.headers['Content-Type'], 'application/json');

  const customCase = res.cases.find((c) => c.category === 'custom');
  assert.ok(customCase);
});

test('evaluateFuzzResponse flags 500 crashes, stack leaks, and malformed 2xx acceptance cleanly', () => {
  const baseMutation = {
    id: 'fc-1',
    category: 'boundary' as const,
    surface: 'query' as const,
    label: 'Numeric Overflow',
    payloadPreview: '9999999999999999',
    method: 'GET',
    url: 'http://127.0.0.1:3000/api/sandbox/fuzz-target',
    headers: {},
  };

  const anomaly = evaluateFuzzResponse({
    mutation: baseMutation,
    status: 500,
    durationMs: 25,
    sizeBytes: 120,
    responseSnippet: 'RangeError: Numeric value out of bounds',
  });
  assert.equal(anomaly.severity, 'anomaly');
  assert.ok(anomaly.findings.some((f) => f.includes('HTTP 500')));
  assert.ok(anomaly.findings.some((f) => f.includes('RangeError:')));

  const handled = evaluateFuzzResponse({
    mutation: { ...baseMutation, id: 'fc-2' },
    status: 422,
    durationMs: 12,
    sizeBytes: 60,
    responseSnippet: '{"error":"Validation failed"}',
  });
  assert.equal(handled.severity, 'handled');

  const malformedWarning = evaluateFuzzResponse({
    mutation: {
      ...baseMutation,
      id: 'fc-3',
      category: 'malformed',
      surface: 'json-body',
      rawBodyOverride: true,
    },
    status: 200,
    durationMs: 10,
    sizeBytes: 20,
    responseSnippet: '{"ok":true}',
  });
  assert.equal(malformedWarning.severity, 'warning');

  const summary = summarizeFuzzResults({
    id: 'fuzz-1',
    targetName: 'Test',
    targetUrl: baseMutation.url,
    method: 'GET',
    status: 'completed',
    startedAt: '2026-12-14T12:00:00.000Z',
    plannedCases: 3,
    results: [
      { ...handled, timestamp: '2026-12-14T12:00:01.000Z' },
      { ...anomaly, timestamp: '2026-12-14T12:00:02.000Z' },
      { ...malformedWarning, timestamp: '2026-12-14T12:00:03.000Z' },
    ],
  });

  assert.equal(summary.anomalies, 1);
  assert.equal(summary.warnings, 1);
  assert.equal(summary.handled, 1);
  // Sorted anomaly first
  assert.equal(summary.results[0].id, 'fc-1');
});

test('networkLogToFuzzTarget extracts existing query param and JSON field names', () => {
  const entry: NetworkLogEntry = {
    id: 'n1',
    timestamp: '2026-12-14T12:00:00.000Z',
    method: 'POST',
    url: 'http://127.0.0.1:3000/api/sandbox/fuzz-target?itemSku=PRB-01',
    host: '127.0.0.1:3000',
    path: '/api/sandbox/fuzz-target?itemSku=PRB-01',
    status: 200,
    statusText: 'OK',
    type: 'xhr',
    source: 'proxy',
    route: 'Direct',
    durationMs: 15,
    sizeBytes: 100,
    requestHeaders: { Accept: 'application/json' },
    responseHeaders: {},
    requestBody: '{"orderNote":"QA","qty":2}',
  };

  const target = networkLogToFuzzTarget(entry);
  assert.equal(target.queryParamName, 'itemSku');
  assert.equal(target.bodyFieldName, 'orderNote');
});

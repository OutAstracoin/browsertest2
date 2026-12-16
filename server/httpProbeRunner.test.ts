import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultProfiles } from '../src/shared/defaults';
import {
  abortableDelay,
  buildProbeRequestHeaders,
  executeTimedHttpRequest,
} from './httpProbeRunner';

test('buildProbeRequestHeaders merges profile headers, target overrides, and fallback User-Agent', () => {
  const profile = createDefaultProfiles()[0];
  profile.customHeaders = [{ id: 'h1', name: 'X-Profile', value: 'alpha', enabled: true }];
  profile.userAgent = 'CustomAgent/1.0';

  const merged = buildProbeRequestHeaders({
    profile,
    respectProfileHeaders: true,
    targetHeaders: { 'X-Target': 'beta' },
  });
  assert.equal(merged['X-Profile'], 'alpha');
  assert.equal(merged['X-Target'], 'beta');
  assert.equal(merged['User-Agent'], 'CustomAgent/1.0');

  const explicitUa = buildProbeRequestHeaders({
    profile,
    respectProfileHeaders: true,
    targetHeaders: { 'user-agent': 'Override/2.0' },
  });
  assert.equal(explicitUa['user-agent'], 'Override/2.0');
  assert.equal(explicitUa['User-Agent'], undefined);

  const ignored = buildProbeRequestHeaders({
    profile,
    respectProfileHeaders: false,
    targetHeaders: { 'X-Only': '1' },
  });
  assert.deepEqual(ignored, { 'X-Only': '1' });
});

test('executeTimedHttpRequest returns status, bytes, retryAfter, and bounded snippet', async () => {
  const controller = new AbortController();
  const fakeFetch: typeof fetch = async () =>
    new Response('hello-world-payload', {
      status: 429,
      headers: { 'retry-after': '15' },
    });

  const result = await executeTimedHttpRequest({
    url: 'http://127.0.0.1:3000/api/sandbox/rate-limited',
    method: 'GET',
    headers: {},
    timeoutMs: 1000,
    parentSignal: controller.signal,
    maxTextSnippetBytes: 5,
    fetchImpl: fakeFetch,
  });

  assert.equal(result.status, 429);
  assert.equal(result.sizeBytes, 'hello-world-payload'.length);
  assert.equal(result.retryAfter, '15');
  assert.equal(result.responseSnippet, 'hello');
  assert.equal(result.error, undefined);
});

test('executeTimedHttpRequest aborts when timeout elapses or parent signal aborts', async () => {
  const controller = new AbortController();
  const hangingFetch: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('aborted')));
    });

  const timedOut = await executeTimedHttpRequest({
    url: 'http://127.0.0.1:3000/api/sandbox/slow',
    method: 'GET',
    headers: {},
    timeoutMs: 25,
    timeoutMessage: 'Probe timed out',
    parentSignal: controller.signal,
    fetchImpl: hangingFetch,
  });

  assert.equal(timedOut.status, 0);
  assert.match(timedOut.error || '', /Probe timed out/);

  controller.abort();
  const aborted = await executeTimedHttpRequest({
    url: 'http://127.0.0.1:3000/api/sandbox/slow',
    method: 'GET',
    headers: {},
    timeoutMs: 1000,
    parentSignal: controller.signal,
    fetchImpl: hangingFetch,
  });
  assert.equal(aborted.status, 0);
  assert.match(aborted.error || '', /Aborted by user/);
});

test('abortableDelay resolves early when any linked AbortSignal aborts', async () => {
  const c1 = new AbortController();
  const c2 = new AbortController();
  const start = Date.now();
  setTimeout(() => c2.abort(), 20);
  await abortableDelay(2000, [c1.signal, c2.signal]);
  assert.ok(Date.now() - start < 400);
});

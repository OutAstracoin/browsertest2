import assert from 'node:assert/strict';
import test from 'node:test';
import type { InterceptedRequest } from '../src/shared/types';
import { RequestInterceptorManager, type CdpFetchTransport } from './interceptorManager';

class StubCdpTransport implements CdpFetchTransport {
  public readonly calls: Array<{ method: string; params?: Record<string, unknown> }> = [];

  public async send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    this.calls.push({ method, params });
    return {} as T;
  }
}

function makeItem(id: string, tabId = 'tab-1'): InterceptedRequest {
  return {
    requestId: id,
    tabId,
    timestamp: '2026-12-14T00:00:00.000Z',
    method: 'GET',
    url: `http://127.0.0.1:3000/api/sandbox/${id}`,
    resourceType: 'Fetch',
    headers: { Accept: 'application/json' },
  };
}

test('RequestInterceptorManager queues paused requests, enforces cap, and dispatches forward/mock/drop', async () => {
  const cdp = new StubCdpTransport();
  const manager = new RequestInterceptorManager(
    { enabled: true, urlPattern: '/api/sandbox/', methods: ['GET', 'POST'] },
    2,
  );

  const emissions: number[] = [];
  manager.on('changed', (items: InterceptedRequest[]) => emissions.push(items.length));

  assert.equal(manager.shouldPause('http://127.0.0.1:3000/api/sandbox/a', 'GET', 'Fetch'), true);
  assert.equal(await manager.pauseRequest(makeItem('r1'), cdp), true);
  assert.equal(await manager.pauseRequest(makeItem('r2'), cdp), true);

  // Queue cap = 2: third request should auto-forward immediately instead of hanging
  assert.equal(await manager.pauseRequest(makeItem('r3'), cdp), false);
  assert.equal(manager.getPending().length, 2);
  assert.equal(cdp.calls[0]?.method, 'Fetch.continueRequest');
  assert.equal(cdp.calls[0]?.params?.requestId, 'r3');

  // Invalid resolution keeps request queued and sends no CDP command
  const badRes = await manager.resolve('r1', { action: 'forward', url: 'file:///etc/passwd' });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.status, 400);
  assert.equal(manager.getPending().length, 2);

  // Mock resolve r1
  const mockRes = await manager.resolve('r1', {
    action: 'mock',
    mockStatus: 202,
    mockHeaders: { 'Content-Type': 'application/json', 'X-Mock': 'yes' },
    mockBody: '{"ok":true}',
  });
  assert.equal(mockRes.ok, true);
  assert.equal(cdp.calls[1]?.method, 'Fetch.fulfillRequest');
  assert.equal(cdp.calls[1]?.params?.responseCode, 202);

  // Drop resolve r2
  const dropRes = await manager.resolve('r2', { action: 'drop' });
  assert.equal(dropRes.ok, true);
  assert.equal(cdp.calls[2]?.method, 'Fetch.failRequest');
  assert.equal(manager.getPending().length, 0);
  assert.deepEqual(emissions, [1, 2, 1, 0]);
});

test('RequestInterceptorManager handles dropAll, clearForTab, and auto-forward on disable', async () => {
  const cdp = new StubCdpTransport();
  const manager = new RequestInterceptorManager({ enabled: true, urlPattern: '', methods: ['GET'] });

  await manager.pauseRequest(makeItem('t1-a', 'tab-1'), cdp);
  await manager.pauseRequest(makeItem('t2-a', 'tab-2'), cdp);
  assert.equal(manager.clearForTab('tab-2'), 1);
  assert.equal(manager.getPending().length, 1);

  const dropped = await manager.dropAll();
  assert.equal(dropped, 1);
  assert.equal(cdp.calls[0]?.method, 'Fetch.failRequest');

  // Re-pause two requests and disable interceptor -> both should auto-forward
  await manager.pauseRequest(makeItem('t1-b', 'tab-1'), cdp);
  await manager.pauseRequest(makeItem('t1-c', 'tab-1'), cdp);
  const forwarded = await manager.updateConfig({ enabled: false, urlPattern: '', methods: ['GET'] });
  assert.equal(forwarded, 2);
  assert.equal(manager.getPending().length, 0);
});

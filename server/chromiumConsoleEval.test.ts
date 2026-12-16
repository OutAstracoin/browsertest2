import assert from 'node:assert/strict';
import test from 'node:test';
import type { CdpCommandClient } from './chromiumCollector';
import { evaluateConsoleExpressionOnCdp } from './chromiumConsoleEval';

test('evaluateConsoleExpressionOnCdp formats primitive results without unnecessary serialization', async () => {
  const calls: Array<{ method: string; params?: Record<string, unknown> }> = [];
  const cdp: CdpCommandClient = {
    async send<T>(method: string, params?: Record<string, unknown>): Promise<T> {
      calls.push({ method, params });
      if (method === 'Runtime.evaluate') {
        return { result: { type: 'number', value: 42, description: '42' } } as T;
      }
      return {} as T;
    },
  };

  const result = await evaluateConsoleExpressionOnCdp(
    cdp,
    { id: 'tab-1', url: 'http://127.0.0.1:3000/sandbox/shop' },
    '40 + 2',
  );

  assert.equal(result.ok, true);
  assert.equal(result.output, '42');
  assert.equal(result.resultType, 'number');
  assert.equal(result.tabId, 'tab-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'Runtime.evaluate');
});

test('evaluateConsoleExpressionOnCdp serializes plain objects and releases objectId', async () => {
  const calls: string[] = [];
  const cdp: CdpCommandClient = {
    async send<T>(method: string): Promise<T> {
      calls.push(method);
      if (method === 'Runtime.evaluate') {
        return {
          result: { type: 'object', className: 'Object', objectId: 'obj-99', description: 'Object' },
        } as T;
      }
      if (method === 'Runtime.callFunctionOn') {
        return { result: { value: '{\n  "ok": true\n}' } } as T;
      }
      return {} as T;
    },
  };

  const result = await evaluateConsoleExpressionOnCdp(
    cdp,
    { id: 'tab-2', url: 'https://example.com' },
    '({ ok: true })',
  );

  assert.equal(result.ok, true);
  assert.equal(result.output, '{\n  "ok": true\n}');
  assert.deepEqual(calls, ['Runtime.evaluate', 'Runtime.callFunctionOn', 'Runtime.releaseObject']);
});

test('evaluateConsoleExpressionOnCdp skips serialization for Window objects and handles exceptions', async () => {
  const calls: string[] = [];
  const cdp: CdpCommandClient = {
    async send<T>(method: string): Promise<T> {
      calls.push(method);
      if (method === 'Runtime.evaluate') {
        return {
          result: { type: 'object', className: 'Window', objectId: 'win-1', description: 'Window' },
        } as T;
      }
      return {} as T;
    },
  };

  const winRes = await evaluateConsoleExpressionOnCdp(cdp, { id: 't1', url: 'about:blank' }, 'window');
  assert.equal(winRes.ok, true);
  assert.deepEqual(calls, ['Runtime.evaluate', 'Runtime.releaseObject']);

  const errCdp: CdpCommandClient = {
    async send<T>(): Promise<T> {
      return {
        exceptionDetails: {
          text: 'Uncaught ReferenceError',
          exception: { type: 'object', subtype: 'error', description: 'ReferenceError: foo is not defined' },
        },
      } as T;
    },
  };
  const errRes = await evaluateConsoleExpressionOnCdp(errCdp, { id: 't1', url: 'about:blank' }, 'foo');
  assert.equal(errRes.ok, false);
  assert.match(errRes.error || '', /foo is not defined/);
});

test('evaluateConsoleExpressionOnCdp enforces hard timeout guard when CDP hangs', async () => {
  const hangingCdp: CdpCommandClient = {
    send: () => new Promise(() => {}),
  };

  await assert.rejects(
    () =>
      evaluateConsoleExpressionOnCdp(
        hangingCdp,
        { id: 't1', url: 'about:blank' },
        'while(true){}',
        { timeoutMs: 20, hardTimeoutPaddingMs: 10 },
      ),
    /timed out after 20ms/,
  );
});

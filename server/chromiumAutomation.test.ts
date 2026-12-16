import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialWorkspaceSnapshot } from '../src/shared/defaults';
import type { MacroStep } from '../src/shared/types';
import { ChromiumAutomationRunner, type AutomationTabHost } from './chromiumAutomation';

function createMockHost(evalHandler: (expression: string) => unknown) {
  const profile = createInitialWorkspaceSnapshot().profiles[0];
  const events: string[] = [];
  const navigatedUrls: string[] = [];
  let frameCaptures = 0;

  const host: AutomationTabHost = {
    getActiveTab: () => ({
      url: navigatedUrls[navigatedUrls.length - 1] || 'http://127.0.0.1:3000/sandbox/shop',
      cdp: {
        send: async <T>(method: string, params?: Record<string, unknown>) => {
          if (method === 'Runtime.evaluate') {
            return { result: { value: evalHandler(String(params?.expression || '')) } } as T;
          }
          return {} as T;
        },
      },
    }),
    getActiveProfile: () => profile,
    navigate: async (url: string) => {
      navigatedUrls.push(url);
      return url;
    },
    dispatchKey: async () => undefined,
    captureSingleFrameFallback: async () => {
      frameCaptures += 1;
    },
    captureSessionSnapshot: async () => ({
      savedAt: new Date().toISOString(),
      url: 'http://127.0.0.1:3000/sandbox/challenge',
      cookies: [],
      localStorage: {},
      sessionStorage: {},
    }),
    emitConsole: (level, message) => events.push(`console:${level}:${message}`),
    emitStepStatus: (s) => events.push(`step:${s.status}:${s.stepId}`),
    emitChallengePaused: () => events.push('challenge-paused'),
    emitChallengeResumed: ({ resumed }) => events.push(`challenge-resumed:${resumed}`),
    emitAutoSessionSaved: () => events.push('auto-session-saved'),
    sleep: async () => undefined,
  };

  return { host, events, navigatedUrls, getFrameCaptures: () => frameCaptures };
}

test('ChromiumAutomationRunner executes enabled steps, skips disabled steps, and reports assertions', async () => {
  const runner = new ChromiumAutomationRunner();
  const { host, navigatedUrls, getFrameCaptures } = createMockHost((expr) => {
    if (expr.includes('el.click()')) return true;
    if (expr.includes('textContent')) return { found: true, actual: 'Order Confirmed #104' };
    return true;
  });

  const steps: MacroStep[] = [
    { id: 's1', action: 'goto', value: '/sandbox/shop', description: 'Open shop', enabled: true },
    { id: 's2', action: 'click', selector: '#disabled-btn', description: 'Skipped', enabled: false },
    { id: 's3', action: 'click', selector: '#buy-btn', description: 'Buy item', enabled: true },
    { id: 's4', action: 'assertText', selector: '#status', value: 'Order Confirmed', description: 'Verify confirmation', enabled: true },
  ];

  const result = await runner.runSteps(steps, host);
  assert.equal(result.ok, true);
  assert.equal(result.completed, 3);
  assert.deepEqual(navigatedUrls, ['/sandbox/shop']);
  assert.equal(getFrameCaptures(), 3);
  assert.equal(runner.isRunning(), false);
});

test('ChromiumAutomationRunner fails cleanly when assertText does not match', async () => {
  const runner = new ChromiumAutomationRunner();
  const { host } = createMockHost(() => ({ found: true, actual: 'Empty cart' }));

  const result = await runner.runSteps(
    [{ id: 'a1', action: 'assertText', selector: '#cart', value: '3 items', description: 'Check cart', enabled: true }],
    host,
  );
  assert.equal(result.ok, false);
  assert.equal(result.completed, 0);
  assert.match(result.message, /Assertion failed/);
});

test('ChromiumAutomationRunner pauses for challenge and resumes with auto session save', async () => {
  const runner = new ChromiumAutomationRunner();
  const { host, events } = createMockHost((expr) => {
    if (expr.includes('#human-check:checked')) return false;
    return true;
  });

  const runPromise = runner.runSteps(
    [{ id: 'c1', action: 'pauseForChallenge', selector: '[data-qa-challenge]', description: 'Human check', enabled: true }],
    host,
  );

  await new Promise((r) => setTimeout(r, 15));
  assert.equal(runner.isChallengePaused(), true);
  runner.resumeChallenge();

  const result = await runPromise;
  assert.equal(result.ok, true);
  assert.equal(result.completed, 1);
  assert.equal(runner.isChallengePaused(), false);
  assert.ok(events.includes('challenge-paused'));
  assert.ok(events.includes('challenge-resumed:true'));
  assert.ok(events.includes('auto-session-saved'));
});

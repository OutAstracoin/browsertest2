import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  createDefaultProfiles,
  createDefaultScrapeConfig,
  createDefaultScriptMonitorConfig,
} from '../src/shared/defaults';
import type {
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  ProxyHeaderRule,
  ScriptCompilationEvent,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
} from '../src/shared/types';
import {
  attachTabCdpListeners,
  type CdpEventClient,
  type ChromiumCdpBridgeHost,
  type ChromiumTabState,
} from './chromiumCdpListeners';

class FakeCdpClient extends EventEmitter implements CdpEventClient {
  public readonly sent: Array<{ method: string; params?: Record<string, unknown> }> = [];
  public async send<T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<T> {
    this.sent.push({ method, params });
    return {} as T;
  }
}

function createHarness(overrides?: Partial<ChromiumCdpBridgeHost>) {
  const cdp = new FakeCdpClient();
  const events: Array<{ event: string; payload: unknown }> = [];
  let seq = 0;
  let tabsChangedCount = 0;
  const tab: ChromiumTabState = {
    id: 'tab-1',
    url: 'http://127.0.0.1:3000/sandbox/shop',
    title: 'Shop',
    cdp,
    sessionRestoreScript: null,
    wsUrls: new Map(),
    cdpPendingRequests: new Map(),
    cdpAssetCandidates: new Map(),
    mockedNetworkOverrides: new Map(),
  };

  const profile = createDefaultProfiles()[0];
  const host: ChromiumCdpBridgeHost = {
    getActiveTabId: () => 'tab-1',
    getActiveProfile: () => profile,
    getScrapeConfig: () => createDefaultScrapeConfig(),
    getScriptMonitorConfig: () => createDefaultScriptMonitorConfig(),
    getOAuthTokens: () => [],
    getMockRules: () => [],
    getProxyHeaderRules: () => [],
    interceptor: {
      shouldPause: () => false,
      pauseRequest: async () => {},
    },
    nextSeq: () => ++seq,
    setLastFrame: () => {},
    emitEvent: (event, payload) => {
      events.push({ event, payload });
    },
    emitTabsChanged: () => {
      tabsChangedCount += 1;
    },
    onTabLoaded: async () => {},
    ...overrides,
  };

  attachTabCdpListeners(tab, host);
  return { cdp, tab, events, getTabsChangedCount: () => tabsChangedCount };
}

test('Fetch.requestPaused blocks matching scripts before V8 compilation', async () => {
  const scriptCfg = {
    ...createDefaultScriptMonitorConfig(),
    enabled: true,
    blockedUrlPatterns: ['tracker.bad.test'],
  };
  const { cdp, events } = createHarness({ getScriptMonitorConfig: () => scriptCfg });

  cdp.emit('Fetch.requestPaused', {
    requestId: 'req-1',
    resourceType: 'Script',
    request: { url: 'https://cdn.tracker.bad.test/analytics.js', method: 'GET', headers: {} },
  });
  await new Promise((r) => setImmediate(r));

  assert.deepEqual(cdp.sent, [
    { method: 'Fetch.failRequest', params: { requestId: 'req-1', errorReason: 'BlockedByClient' } },
  ]);
  const scriptEvt = events.find((e) => e.event === 'script-event')?.payload as ScriptCompilationEvent;
  assert.equal(scriptEvt.blocked, true);
  assert.equal(scriptEvt.kind, 'external-script');
});

test('Fetch.requestPaused fulfills mock rule and redacts OAuth token in cdp-network log', async () => {
  const oauthTokens: OAuthTokenEntry[] = [
    {
      id: 'tok-1',
      name: 'Sandbox',
      urlPattern: '127.0.0.1',
      tokenType: 'Bearer',
      headerName: 'Authorization',
      accessToken: 'super-secret-value-1234',
      enabled: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  const mockRules: MockRule[] = [
    {
      id: 'mock-1',
      name: 'Mock Orders',
      enabled: true,
      urlPattern: '/api/sandbox/orders',
      matchType: 'contains',
      method: 'GET',
      statusCode: 201,
      delayMs: 0,
      responseHeaders: { 'Content-Type': 'application/json' },
      responseBody: '{"mocked":true}',
      updatedAt: new Date().toISOString(),
    },
  ];
  const proxyHeaderRules: ProxyHeaderRule[] = [
    {
      id: 'ph-1',
      name: 'X-QA-Tag',
      value: 'staging',
      scope: 'all',
      domainPattern: '',
      enabled: true,
      overwrite: true,
      updatedAt: new Date().toISOString(),
    },
  ];

  const { cdp, events } = createHarness({
    getOAuthTokens: () => oauthTokens,
    getMockRules: () => mockRules,
    getProxyHeaderRules: () => proxyHeaderRules,
  });

  cdp.emit('Fetch.requestPaused', {
    requestId: 'req-mock',
    resourceType: 'Fetch',
    request: { url: 'http://127.0.0.1:3000/api/sandbox/orders', method: 'GET', headers: {} },
  });
  await new Promise((r) => setImmediate(r));

  assert.equal(cdp.sent[0]?.method, 'Fetch.fulfillRequest');
  assert.equal(cdp.sent[0]?.params?.responseCode, 201);

  const netLog = events.find((e) => e.event === 'cdp-network')?.payload as NetworkLogEntry;
  assert.equal(netLog.status, 201);
  assert.equal(netLog.route, 'Mock Rule · Mock Orders');
  assert.equal(netLog.requestHeaders['X-QA-Tag'], 'staging');
  assert.notEqual(netLog.requestHeaders['Authorization'], 'Bearer super-secret-value-1234');
  assert.match(netLog.requestHeaders['Authorization'] || '', /\[REDACTED\]|Bearer \*\*\*/i);
});

test('WebSocket CDP listeners track open, frames, and close counts accurately', () => {
  const { cdp, events } = createHarness();

  cdp.emit('Network.webSocketCreated', { requestId: 'ws-1', url: 'wss://echo.example.com/ws' });
  cdp.emit('Network.webSocketFrameSent', {
    requestId: 'ws-1',
    response: { opcode: 1, payloadData: '{"ping":1}' },
  });
  cdp.emit('Network.webSocketClosed', { requestId: 'ws-1' });

  const connEvents = events
    .filter((e) => e.event === 'ws-connection')
    .map((e) => e.payload as WebSocketConnectionInfo);
  assert.equal(connEvents.length, 3);
  assert.equal(connEvents[0].status, 'open');
  assert.equal(connEvents[1].frameCount, 1);
  assert.equal(connEvents[2].status, 'closed');

  const frame = events.find((e) => e.event === 'ws-frame')?.payload as WebSocketFrameEntry;
  assert.equal(frame.direction, 'sent');
  assert.equal(frame.payloadText, '{"ping":1}');
});

test('Debugger.scriptParsed classifies wasm, source maps, and removes one-shot session restore scripts on DOM ready', () => {
  const { cdp, tab, events } = createHarness();
  tab.sessionRestoreScript = { identifier: 'restore-7', origin: 'http://127.0.0.1:3000' };

  cdp.emit('Page.domContentEventFired', {});
  assert.equal(tab.sessionRestoreScript, null);
  assert.deepEqual(cdp.sent[0], {
    method: 'Page.removeScriptToEvaluateOnNewDocument',
    params: { identifier: 'restore-7' },
  });

  cdp.emit('Debugger.scriptParsed', {
    url: 'https://cdn.example.com/app.bundle.js',
    sourceMapURL: 'app.bundle.js.map',
    length: 4200,
    isModule: true,
    startLine: 0,
  });
  const parsed = events.find((e) => e.event === 'script-event')?.payload as ScriptCompilationEvent;
  assert.equal(parsed.kind, 'bundler-sourcemap');
  assert.equal(parsed.sourceMapUrl, 'app.bundle.js.map');
});

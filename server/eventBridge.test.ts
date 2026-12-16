import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createDefaultScrapeConfig, createInitialWorkspaceSnapshot } from '../src/shared/defaults';
import type {
  ConsoleLogEntry,
  LoadTestRunSummary,
  NetworkLogEntry,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from '../src/shared/types';
import {
  MAX_NETWORK_BUFFER,
  MAX_WS_CONNECTIONS,
  wireWorkbenchEvents,
} from './eventBridge';

test('wireWorkbenchEvents caps ring buffers, gates scraping, and persists finished load test runs', () => {
  const proxyServer = new EventEmitter();
  const chromium = new EventEmitter();
  const loadTester = new EventEmitter();
  const fuzzRunner = new EventEmitter();
  const broadcasts: Array<{ type: string; payload: unknown }> = [];
  const recordedNetwork: string[] = [];
  let workspace: WorkspaceSnapshot = createInitialWorkspaceSnapshot();

  const networkBuffer: NetworkLogEntry[] = [];
  const consoleBuffer: ConsoleLogEntry[] = [];
  const wsFramesBuffer: WebSocketFrameEntry[] = [];
  const wsConnectionsMap = new Map<string, WebSocketConnectionInfo>();
  const scrapeConfig = {
    ...createDefaultScrapeConfig(),
    enabled: true,
    captureNetworkPayloads: true,
    excludedUrlRules: [{ id: 'ex1', pattern: 'skip.local', enabled: true }],
  };

  wireWorkbenchEvents({
    proxyServer,
    chromium,
    loadTester,
    fuzzRunner,
    recorder: { pushFrameBase64: () => {} },
    scrapeLogger: {
      recordScrapedNetwork: (rec) => recordedNetwork.push(rec.url),
      recordStorageChange: () => {},
      recordMessaging: () => {},
      recordScriptEvent: () => {},
      recordScrapedAsset: () => null,
    },
    vault: { getSnapshot: () => workspace },
    workspaceService: {
      mutate: (fn) => {
        workspace = fn(workspace);
        return workspace;
      },
      saveProfileSession: () => true,
    },
    getScrapeConfig: () => scrapeConfig,
    getStatePayload: () => ({ workspace }),
    broadcastWs: (msg) => broadcasts.push(msg),
    networkBuffer,
    consoleBuffer,
    wsFramesBuffer,
    wsConnectionsMap,
  });

  // Ring buffer cap & scrape exclusion gating
  for (let i = 0; i < MAX_NETWORK_BUFFER + 15; i++) {
    proxyServer.emit('traffic', {
      id: `n-${i}`,
      timestamp: new Date().toISOString(),
      method: 'GET',
      url: i === 0 ? 'http://skip.local/secret' : `http://example.com/item/${i}`,
      host: i === 0 ? 'skip.local' : 'example.com',
      path: `/item/${i}`,
      status: 200,
      statusText: 'OK',
      type: 'http',
      source: 'proxy',
      route: 'Direct',
      durationMs: 10,
      sizeBytes: 100,
      requestHeaders: {},
      responseHeaders: {},
    } satisfies NetworkLogEntry);
  }
  assert.equal(networkBuffer.length, MAX_NETWORK_BUFFER);
  assert.equal(recordedNetwork.includes('http://skip.local/secret'), false);
  assert.equal(recordedNetwork.length, MAX_NETWORK_BUFFER + 14);

  // WebSocket connection map eviction cap
  for (let i = 0; i < MAX_WS_CONNECTIONS + 5; i++) {
    chromium.emit('ws-connection', {
      id: `ws-${i}`,
      url: `wss://example.com/${i}`,
      status: 'open',
      createdAt: new Date().toISOString(),
      frameCount: 0,
    } satisfies WebSocketConnectionInfo);
  }
  assert.equal(wsConnectionsMap.size, MAX_WS_CONNECTIONS);
  assert.equal(wsConnectionsMap.has('ws-0'), false);

  // Finished load test persists history and broadcasts state-sync
  const summary = { id: 'lt-test-1', suiteName: 'Smoke' } as LoadTestRunSummary;
  loadTester.emit('finished', summary);
  assert.equal(workspace.loadTestHistory?.[0]?.id, 'lt-test-1');
  assert.ok(broadcasts.some((b) => b.type === 'state-sync'));
});

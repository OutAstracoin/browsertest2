import type { EventEmitter } from 'node:events';
import { shouldScrapeUrl } from '../src/shared/rules';
import type {
  ConsoleLogEntry,
  FuzzRunSummary,
  InterceptedRequest,
  LoadTestRunSummary,
  MessagingRecord,
  NetworkLogEntry,
  SavedSessionState,
  ScrapeConfig,
  ScreencastFrame,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  ScriptCompilationEvent,
  StorageChangeRecord,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from '../src/shared/types';

export const MAX_NETWORK_BUFFER = 250;
export const MAX_CONSOLE_BUFFER = 250;
export const MAX_WS_FRAMES_BUFFER = 300;
export const MAX_WS_CONNECTIONS = 40;
export const MAX_LOAD_TEST_HISTORY = 20;

export interface EventBridgeScrapeLogger {
  recordScrapedNetwork(record: ScrapedNetworkRecord, writeFile: boolean, fileName: string): void;
  recordStorageChange(record: StorageChangeRecord, writeFile: boolean, fileName: string): void;
  recordMessaging(record: MessagingRecord, writeFile: boolean, fileName: string): void;
  recordScriptEvent(evt: ScriptCompilationEvent, writeFile: boolean, fileName: string): void;
  recordScrapedAsset(
    rawAsset: {
      url: string;
      pageUrl: string;
      mimeType: string;
      cdpResourceType?: string;
      data: Buffer;
      source: 'cdp-network' | 'cdp-resource-tree' | 'dom-inline' | 'dom-snapshot';
      status?: number;
      suggestedName?: string;
    },
    cfg: ScrapeConfig,
  ): ScrapedAssetRecord | null;
}

export interface WorkbenchEventBridgeDeps {
  proxyServer: EventEmitter;
  chromium: EventEmitter;
  loadTester: EventEmitter;
  fuzzRunner: EventEmitter;
  recorder: { pushFrameBase64(base64: string): void };
  scrapeLogger: EventBridgeScrapeLogger;
  projectDb?: {
    enqueueHttpTransaction(entry: NetworkLogEntry): void;
    enqueueWsFrame(frame: WebSocketFrameEntry): void;
  };
  vault: { getSnapshot(): WorkspaceSnapshot | null };
  workspaceService: {
    mutate(mutator: (base: WorkspaceSnapshot) => WorkspaceSnapshot): WorkspaceSnapshot;
    saveProfileSession(profileId: string, snapshot: SavedSessionState): unknown;
  };
  getScrapeConfig: () => ScrapeConfig;
  getStatePayload: () => unknown;
  broadcastWs: (message: { type: string; payload: unknown }) => void;
  networkBuffer: NetworkLogEntry[];
  consoleBuffer: ConsoleLogEntry[];
  wsFramesBuffer: WebSocketFrameEntry[];
  wsConnectionsMap: Map<string, WebSocketConnectionInfo>;
}

/**
 * Wires real-time domain events from Proxy, Chromium, LoadTester, and Fuzzer
 * into bounded memory ring buffers, ScrapeLogger, SessionVideoRecorder, and WebSocket broadcasts.
 */
export function wireWorkbenchEvents(deps: WorkbenchEventBridgeDeps): {
  pushConsole: (entry: ConsoleLogEntry) => void;
} {
  const {
    proxyServer,
    chromium,
    loadTester,
    fuzzRunner,
    recorder,
    scrapeLogger,
    projectDb,
    vault,
    workspaceService,
    getScrapeConfig,
    getStatePayload,
    broadcastWs,
    networkBuffer,
    consoleBuffer,
    wsFramesBuffer,
    wsConnectionsMap,
  } = deps;

  const handleScrapedNetwork = (entry: NetworkLogEntry) => {
    const cfg = getScrapeConfig();
    if (!cfg.enabled || !cfg.captureNetworkPayloads) return;
    if (!shouldScrapeUrl(entry.url, cfg)) return;
    const rec: ScrapedNetworkRecord = {
      id: `sn-${entry.id}`,
      timestamp: entry.timestamp,
      direction: entry.requestBody ? 'exchange' : 'received',
      method: entry.method,
      url: entry.url,
      status: entry.status,
      headers: { ...entry.requestHeaders, ...entry.responseHeaders },
      bodySnippet: entry.requestBody
        ? `REQ: ${entry.requestBody}\nRES: ${entry.responseBodySnippet || ''}`
        : entry.responseBodySnippet,
      sizeBytes: entry.sizeBytes,
    };
    scrapeLogger.recordScrapedNetwork(rec, cfg.writeExternalFile, cfg.logFileName);
    broadcastWs({ type: 'scrape-network', payload: rec });
  };

  const pushNetwork = (entry: NetworkLogEntry) => {
    networkBuffer.unshift(entry);
    if (networkBuffer.length > MAX_NETWORK_BUFFER) networkBuffer.length = MAX_NETWORK_BUFFER;
    projectDb?.enqueueHttpTransaction(entry);
    broadcastWs({ type: 'network', payload: entry });
    handleScrapedNetwork(entry);
  };

  const pushConsole = (entry: ConsoleLogEntry) => {
    consoleBuffer.unshift(entry);
    if (consoleBuffer.length > MAX_CONSOLE_BUFFER) consoleBuffer.length = MAX_CONSOLE_BUFFER;
    broadcastWs({ type: 'console', payload: entry });
  };

  proxyServer.on('traffic', pushNetwork);
  chromium.on('cdp-network', pushNetwork);
  chromium.on('console', pushConsole);

  chromium.on('storage-change', (record: StorageChangeRecord) => {
    const cfg = getScrapeConfig();
    if (!cfg.enabled || !cfg.captureStorageChanges) return;
    if (!shouldScrapeUrl(record.url, cfg)) return;
    scrapeLogger.recordStorageChange(record, cfg.writeExternalFile, cfg.logFileName);
    broadcastWs({ type: 'scrape-storage', payload: record });
  });

  chromium.on('messaging', (record: MessagingRecord) => {
    const cfg = getScrapeConfig();
    if (!cfg.enabled || !cfg.captureMessaging) return;
    if (!shouldScrapeUrl(record.url, cfg)) return;
    scrapeLogger.recordMessaging(record, cfg.writeExternalFile, cfg.logFileName);
    broadcastWs({ type: 'scrape-messaging', payload: record });
  });

  chromium.on('script-event', (evt: ScriptCompilationEvent) => {
    const cfg = getScrapeConfig();
    scrapeLogger.recordScriptEvent(evt, cfg.enabled && cfg.writeExternalFile, cfg.logFileName);
    broadcastWs({ type: 'script-event', payload: evt });
  });

  chromium.on(
    'scraped-asset',
    (rawAsset: {
      url: string;
      pageUrl: string;
      mimeType: string;
      cdpResourceType?: string;
      data: Buffer;
      source: 'cdp-network' | 'cdp-resource-tree' | 'dom-inline' | 'dom-snapshot';
      status?: number;
      suggestedName?: string;
    }) => {
      const recorded = scrapeLogger.recordScrapedAsset(rawAsset, getScrapeConfig());
      if (recorded) {
        broadcastWs({ type: 'scrape-asset', payload: recorded });
      }
    },
  );

  chromium.on('tabs-changed', (payload) => broadcastWs({ type: 'tabs', payload }));
  chromium.on('intercepts-changed', (payload: InterceptedRequest[]) =>
    broadcastWs({ type: 'intercepts-changed', payload }),
  );

  chromium.on('ws-frame', (frame: WebSocketFrameEntry) => {
    wsFramesBuffer.unshift(frame);
    if (wsFramesBuffer.length > MAX_WS_FRAMES_BUFFER) wsFramesBuffer.length = MAX_WS_FRAMES_BUFFER;
    projectDb?.enqueueWsFrame(frame);
    broadcastWs({ type: 'ws-frame', payload: frame });
  });

  chromium.on('ws-connection', (conn: WebSocketConnectionInfo) => {
    wsConnectionsMap.set(conn.id, conn);
    if (wsConnectionsMap.size > MAX_WS_CONNECTIONS) {
      const oldestKey = wsConnectionsMap.keys().next().value;
      if (oldestKey) wsConnectionsMap.delete(oldestKey);
    }
    broadcastWs({ type: 'ws-connection', payload: conn });
  });

  fuzzRunner.on('progress', (summary: FuzzRunSummary) =>
    broadcastWs({ type: 'fuzz-progress', payload: summary }),
  );
  fuzzRunner.on('finished', (summary: FuzzRunSummary) =>
    broadcastWs({ type: 'fuzz-progress', payload: summary }),
  );
  loadTester.on('progress', (summary: LoadTestRunSummary) =>
    broadcastWs({ type: 'load-test-progress', payload: summary }),
  );

  loadTester.on('finished', (summary: LoadTestRunSummary) => {
    try {
      if (vault.getSnapshot()) {
        workspaceService.mutate((base) => ({
          ...base,
          loadTestHistory: [
            summary,
            ...(base.loadTestHistory || []).filter((item) => item.id !== summary.id),
          ].slice(0, MAX_LOAD_TEST_HISTORY),
        }));
      }
    } catch {
      // Vault might be locked while run finished
    }
    broadcastWs({ type: 'load-test-progress', payload: summary });
    broadcastWs({ type: 'state-sync', payload: getStatePayload() });
  });

  chromium.on('frame', (frame: ScreencastFrame) => {
    recorder.pushFrameBase64(frame.data);
    broadcastWs({ type: 'frame', payload: frame });
  });

  chromium.on('navigated', (payload: { url: string }) => broadcastWs({ type: 'navigated', payload }));
  chromium.on('macro-step-recorded', (step) => broadcastWs({ type: 'macro-recorded', payload: step }));
  chromium.on('automation-step', (status) => broadcastWs({ type: 'automation-step', payload: status }));
  chromium.on('challenge-paused', (info) => broadcastWs({ type: 'challenge-paused', payload: info }));
  chromium.on('challenge-resumed', (info) => broadcastWs({ type: 'challenge-resumed', payload: info }));

  chromium.on('auto-session-saved', ({ profileId, snapshot }: { profileId: string; snapshot: SavedSessionState }) => {
    if (workspaceService.saveProfileSession(profileId, snapshot)) {
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
    }
  });

  return { pushConsole };
}

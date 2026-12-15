import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { ChromiumEngine } from './server/chromium';
import type { StatePayload, WorkbenchContext } from './server/context';
import { ExtensionStore } from './server/extensions';
import { ApiFuzzRunner } from './server/fuzzer';
import { LoadTestRunner } from './server/loadTester';
import { MiddlemanProxyServer } from './server/proxy';
import { SessionVideoRecorder } from './server/recorder';
import { registerAutomationRoutes } from './server/routes/automationRoutes';
import { registerBrowserRoutes } from './server/routes/browserRoutes';
import { registerInspectorRoutes } from './server/routes/inspectorRoutes';
import { registerSandboxRoutes } from './server/sandbox';
import { ScrapeLogger } from './server/scraper';
import { EncryptedVaultStore } from './server/vault';
import {
  createDefaultExtensions,
  createDefaultInterceptorConfig,
  createDefaultMockRules,
  createDefaultOAuthTokens,
  createDefaultProxyHeaderRules,
  createDefaultScrapeConfig,
  createDefaultScriptMonitorConfig,
  createInitialWorkspaceSnapshot,
  normalizeWorkspaceSnapshot,
} from './src/shared/defaults';
import { resolveDataDir } from './src/shared/electronConfig';
import { shouldScrapeUrl } from './src/shared/rules';
import type {
  BrowserProfile,
  ChromiumExtension,
  ConsoleLogEntry,
  FuzzRunSummary,
  InterceptedRequest,
  LoadTestRunSummary,
  MessagingRecord,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScrapedNetworkRecord,
  ScriptCompilationEvent,
  ScriptMonitorConfig,
  StorageChangeRecord,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from './src/shared/types';

export interface WorkbenchServerOptions {
  port?: number;
  host?: string;
  dataDir?: string;
  staticDir?: string;
  production?: boolean;
  registerSignalHandlers?: boolean;
}

export interface WorkbenchServerHandle {
  port: number;
  origin: string;
  proxyPort: number;
  dataDir: string;
  shutdown: () => Promise<void>;
}

export async function startWorkbenchServer(
  options: WorkbenchServerOptions = {},
): Promise<WorkbenchServerHandle> {
  const requestedPort = options.port ?? Number(process.env.PORT || 3000);
  const host = options.host ?? '0.0.0.0';
  const isProduction = options.production ?? process.env.NODE_ENV === 'production';
  const dataDir = path.resolve(
    resolveDataDir({
      explicitDataDir: options.dataDir,
      envDataDir: process.env.PRISMQA_DATA_DIR,
      cwd: process.cwd(),
    }),
  );
  fs.mkdirSync(dataDir, { recursive: true });

  let localOrigin = `http://127.0.0.1:${requestedPort || 3000}`;

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));
  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  const vault = new EncryptedVaultStore(dataDir);
  let offlineMemorySnapshot: WorkspaceSnapshot = normalizeWorkspaceSnapshot(
    vault.getSnapshot() || createInitialWorkspaceSnapshot(),
  );

  const getActiveSnapshot = (): WorkspaceSnapshot => {
    const fromVault = vault.getSnapshot();
    if (fromVault) {
      const normalized = normalizeWorkspaceSnapshot(fromVault);
      offlineMemorySnapshot = normalized;
      return normalized;
    }
    return offlineMemorySnapshot;
  };

  const getActiveProfile = (): BrowserProfile => {
    const snap = getActiveSnapshot();
    const matched = snap.profiles.find((p) => p.id === snap.activeProfileId) || snap.profiles[0];
    if (matched) return matched;
    return createInitialWorkspaceSnapshot().profiles[0];
  };

  const getPlugins = (): PluginDefinition[] => getActiveSnapshot().plugins;
  const getScrapeConfig = (): ScrapeConfig => getActiveSnapshot().scrapeConfig || createDefaultScrapeConfig();
  const getScriptConfig = (): ScriptMonitorConfig =>
    getActiveSnapshot().scriptMonitorConfig || createDefaultScriptMonitorConfig();
  const getInterceptorConfig = (): RequestInterceptorConfig =>
    getActiveSnapshot().interceptorConfig || createDefaultInterceptorConfig();
  const getOAuthTokens = (): OAuthTokenEntry[] =>
    getActiveSnapshot().oauthTokens || createDefaultOAuthTokens();
  const getMockRules = (): MockRule[] =>
    getActiveSnapshot().mockRules || createDefaultMockRules();
  const getProxyHeaderRules = (): ProxyHeaderRule[] =>
    getActiveSnapshot().proxyHeaderRules || createDefaultProxyHeaderRules();
  const getExtensions = (): ChromiumExtension[] => getActiveSnapshot().extensions || createDefaultExtensions();

  const scrapeLogger = new ScrapeLogger(path.join(dataDir, 'scrapes'));
  const extensionStore = new ExtensionStore(path.join(dataDir, 'extensions'));
  extensionStore.syncAll(getExtensions());

  const proxyServer = new MiddlemanProxyServer(
    getActiveProfile,
    getPlugins,
    getOAuthTokens,
    getMockRules,
    getProxyHeaderRules,
  );
  const proxyPort = await proxyServer.start();

  const chromium = new ChromiumEngine({
    proxyPort,
    localOrigin,
    profilesRootDir: path.join(dataDir, 'browser-profiles'),
    initialProfile: getActiveProfile(),
    initialPlugins: getPlugins(),
    initialScrapeConfig: getScrapeConfig(),
    initialScriptMonitorConfig: getScriptConfig(),
    initialInterceptorConfig: getInterceptorConfig(),
    initialOAuthTokens: getOAuthTokens(),
    initialMockRules: getMockRules(),
    initialProxyHeaderRules: getProxyHeaderRules(),
    initialExtensions: getExtensions(),
  });

  const networkBuffer: NetworkLogEntry[] = [];
  const consoleBuffer: ConsoleLogEntry[] = [];
  const wsFramesBuffer: WebSocketFrameEntry[] = [];
  const wsConnectionsMap = new Map<string, WebSocketConnectionInfo>();

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const wssEcho = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();

  function broadcastWs(message: { type: string; payload: unknown }) {
    if (clients.size === 0) return;
    const serialized = JSON.stringify(message);
    for (const client of clients) {
      if (client.readyState === client.OPEN) {
        client.send(serialized);
      }
    }
  }

  function getStatePayload(): StatePayload {
    const vaultSummary = vault.getSummary();
    return {
      vault: vaultSummary,
      proxyPort,
      browser: chromium.getStatus(),
      workspace: vaultSummary.unlocked ? getActiveSnapshot() : null,
      pendingIntercepts: chromium.getPendingIntercepts(),
    };
  }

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
    if (networkBuffer.length > 250) networkBuffer.length = 250;
    broadcastWs({ type: 'network', payload: entry });
    handleScrapedNetwork(entry);
  };

  const pushConsole = (entry: ConsoleLogEntry) => {
    consoleBuffer.unshift(entry);
    if (consoleBuffer.length > 250) consoleBuffer.length = 250;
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
    const writeFile = cfg.enabled && cfg.writeExternalFile;
    scrapeLogger.recordScriptEvent(evt, writeFile, cfg.logFileName);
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
      const cfg = getScrapeConfig();
      const recorded = scrapeLogger.recordScrapedAsset(rawAsset, cfg);
      if (recorded) {
        broadcastWs({ type: 'scrape-asset', payload: recorded });
      }
    },
  );

  chromium.on('tabs-changed', (payload) => {
    broadcastWs({ type: 'tabs', payload });
  });

  chromium.on('intercepts-changed', (payload: InterceptedRequest[]) => {
    broadcastWs({ type: 'intercepts-changed', payload });
  });

  chromium.on('ws-frame', (frame: WebSocketFrameEntry) => {
    wsFramesBuffer.unshift(frame);
    if (wsFramesBuffer.length > 300) wsFramesBuffer.length = 300;
    broadcastWs({ type: 'ws-frame', payload: frame });
  });

  chromium.on('ws-connection', (conn: WebSocketConnectionInfo) => {
    wsConnectionsMap.set(conn.id, conn);
    if (wsConnectionsMap.size > 40) {
      const oldestKey = wsConnectionsMap.keys().next().value;
      if (oldestKey) wsConnectionsMap.delete(oldestKey);
    }
    broadcastWs({ type: 'ws-connection', payload: conn });
  });

  const recorder = new SessionVideoRecorder(path.join(dataDir, 'recordings'));
  const loadTester = new LoadTestRunner(localOrigin);
  const fuzzRunner = new ApiFuzzRunner(localOrigin);

  fuzzRunner.on('progress', (summary: FuzzRunSummary) => {
    broadcastWs({ type: 'fuzz-progress', payload: summary });
  });

  fuzzRunner.on('finished', (summary: FuzzRunSummary) => {
    broadcastWs({ type: 'fuzz-progress', payload: summary });
  });

  loadTester.on('progress', (summary: LoadTestRunSummary) => {
    broadcastWs({ type: 'load-test-progress', payload: summary });
  });

  loadTester.on('finished', (summary: LoadTestRunSummary) => {
    try {
      if (vault.getSnapshot()) {
        vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          return {
            ...base,
            loadTestHistory: [
              summary,
              ...(base.loadTestHistory || []).filter((item) => item.id !== summary.id),
            ].slice(0, 20),
          };
        });
      }
    } catch {
      // Vault might be locked while run finished
    }
    broadcastWs({ type: 'load-test-progress', payload: summary });
    broadcastWs({ type: 'state-sync', payload: getStatePayload() });
  });

  chromium.on('frame', (frame: { data: string; width: number; height: number }) => {
    recorder.pushFrameBase64(frame.data);
    broadcastWs({ type: 'frame', payload: frame });
  });

  chromium.on('navigated', (payload: { url: string }) => {
    broadcastWs({ type: 'navigated', payload });
  });

  chromium.on('macro-step-recorded', (step) => {
    broadcastWs({ type: 'macro-recorded', payload: step });
  });

  chromium.on('automation-step', (status) => {
    broadcastWs({ type: 'automation-step', payload: status });
  });

  chromium.on('challenge-paused', (info) => {
    broadcastWs({ type: 'challenge-paused', payload: info });
  });

  chromium.on('challenge-resumed', (info) => {
    broadcastWs({ type: 'challenge-resumed', payload: info });
  });

  chromium.on('auto-session-saved', ({ profileId, snapshot }) => {
    if (vault.getSnapshot()) {
      vault.updateSnapshot((ws) => ({
        ...normalizeWorkspaceSnapshot(ws),
        profiles: ws.profiles.map((p) =>
          p.id === profileId ? { ...p, savedSession: snapshot, updatedAt: new Date().toISOString() } : p,
        ),
      }));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
    }
  });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '/';
    const pathname = reqUrl.split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws-echo') {
      wssEcho.handleUpgrade(request, socket, head, (ws) => {
        wssEcho.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wssEcho.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'welcome', service: 'PrismQA Sandbox WS Echo', ts: new Date().toISOString() }));
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        ws.send(data, { binary: true });
      } else {
        const text = data.toString('utf8');
        ws.send(JSON.stringify({ echo: text, serverTs: new Date().toISOString() }));
      }
    });
  });

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(
      JSON.stringify({
        type: 'init',
        payload: {
          ...getStatePayload(),
          networkLogs: networkBuffer.slice(0, 100),
          consoleLogs: consoleBuffer.slice(0, 100),
          scrapedNetwork: scrapeLogger.scrapedNetwork.slice(0, 100),
          storageChanges: scrapeLogger.storageChanges.slice(0, 100),
          messagingRecords: scrapeLogger.messagingRecords.slice(0, 100),
          scriptEvents: scrapeLogger.scriptEvents.slice(0, 120),
          scrapedAssets: scrapeLogger.scrapedAssets.slice(0, 150),
          wsFrames: wsFramesBuffer.slice(0, 150),
          wsConnections: Array.from(wsConnectionsMap.values()),
          activeLoadTest: loadTester.getLatestSummary(),
          activeFuzzRun: fuzzRunner.getLatestSummary(),
        },
      }),
    );

    void chromium.captureSingleFrameFallback();

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as { type: string; payload?: Record<string, unknown> };
        if (msg.type === 'mouse' && msg.payload) {
          await chromium.dispatchMouse(msg.payload as Parameters<ChromiumEngine['dispatchMouse']>[0]);
        } else if (msg.type === 'key' && msg.payload) {
          await chromium.dispatchKey(msg.payload as Parameters<ChromiumEngine['dispatchKey']>[0]);
        }
      } catch {
        // Ignore malformed input frame
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  const workbenchContext: WorkbenchContext = {
    vault,
    chromium,
    scrapeLogger,
    extensionStore,
    recorder,
    loadTester,
    fuzzRunner,
    proxyPort,
    networkBuffer,
    consoleBuffer,
    wsFramesBuffer,
    wsConnectionsMap,
    getActiveSnapshot,
    getActiveProfile,
    getPlugins,
    getScrapeConfig,
    getScriptConfig,
    getInterceptorConfig,
    getOAuthTokens,
    getMockRules,
    getProxyHeaderRules,
    getExtensions,
    getStatePayload,
    broadcastWs,
  };

  // Register built-in QA Sandbox Target Pages and modular API routes
  registerSandboxRoutes(app);
  registerBrowserRoutes(app, workbenchContext);
  registerInspectorRoutes(app, workbenchContext);
  registerAutomationRoutes(app, workbenchContext);

  // Express JSON error fallback for malformed JSON request bodies or unhandled errors
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    res.status(status).json({ error: message });
  });

  // Mount Vite middleware in development or static dist in production
  if (isProduction) {
    const distDir = path.resolve(options.staticDir || process.env.PRISMQA_STATIC_DIR || path.join(process.cwd(), 'dist'));
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    loadTester.stop();
    fuzzRunner.stop();
    await recorder.stop().catch(() => undefined);
    await chromium.stop().catch(() => undefined);
    await proxyServer.stop().catch(() => undefined);
    for (const client of clients) {
      try {
        client.close();
      } catch {
        // Ignore
      }
    }
    await Promise.all([
      new Promise<void>((resolve) => wss.close(() => resolve())),
      new Promise<void>((resolve) => wssEcho.close(() => resolve())),
      new Promise<void>((resolve) => httpServer.close(() => resolve())),
    ]);
  };

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      httpServer.off('error', onError);
      reject(err);
    };
    httpServer.once('error', onError);
    httpServer.listen(requestedPort, host, () => {
      httpServer.off('error', onError);
      resolve();
    });
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  localOrigin = `http://127.0.0.1:${actualPort}`;
  chromium.setLocalOrigin(localOrigin);
  loadTester.setLocalOrigin(localOrigin);
  fuzzRunner.setLocalOrigin(localOrigin);

  console.log(`PrismQA Workbench listening on http://${host}:${actualPort} (Middleman Proxy :${proxyPort})`);

  // Boot real Chromium engine in background so server/window responds immediately
  void chromium
    .launch(getActiveProfile(), getPlugins(), '/sandbox/shop')
    .then(() => {
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
    })
    .catch((err) => {
      pushConsole({
        id: `boot-err-${Date.now()}`,
        timestamp: new Date().toISOString(),
        level: 'error',
        source: 'browser',
        message: `Chromium launch warning: ${err instanceof Error ? err.message : String(err)}`,
      });
    });

  if (options.registerSignalHandlers !== false) {
    const handleSignal = () => {
      void shutdown().finally(() => process.exit(0));
    };
    process.once('SIGTERM', handleSignal);
    process.once('SIGINT', handleSignal);
  }

  return {
    port: actualPort,
    origin: localOrigin,
    proxyPort,
    dataDir,
    shutdown,
  };
}

const isElectronProcess = Boolean((process.versions as Record<string, string | undefined>).electron);
if (!isElectronProcess && process.env.PRISMQA_EMBEDDED_SERVER !== '1') {
  startWorkbenchServer().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
  });
}

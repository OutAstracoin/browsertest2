import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { ChromiumEngine } from './server/chromium';
import { resolveErrorMessage, resolveErrorStatus, type WorkbenchContext } from './server/context';
import { wireWorkbenchEvents } from './server/eventBridge';
import { ExtensionStore } from './server/extensions';
import { ApiFuzzRunner } from './server/fuzzer';
import { LoadTestRunner } from './server/loadTester';
import { ProjectDatabaseEngine } from './server/projectDb';
import { MiddlemanProxyServer } from './server/proxy';
import { SessionVideoRecorder } from './server/recorder';
import { registerAutomationRoutes } from './server/routes/automationRoutes';
import { registerBrowserRoutes } from './server/routes/browserRoutes';
import { registerInspectorRoutes } from './server/routes/inspectorRoutes';
import { registerProxyPolicyRoutes } from './server/routes/proxyPolicyRoutes';
import { registerScrapeRoutes } from './server/routes/scrapeRoutes';
import { registerSecurityWorkbenchRoutes } from './server/routes/securityWorkbenchRoutes';
import { registerSandboxRoutes } from './server/sandbox';
import { ScrapeLogger } from './server/scraper';
import { LocalCertificateAuthority } from './server/tlsCa';
import { EncryptedVaultStore } from './server/vault';
import { WorkspaceService } from './server/workspaceService';
import { resolveDataDir } from './src/shared/electronConfig';
import type {
  ConsoleLogEntry,
  NetworkLogEntry,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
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
  const host = options.host ?? '127.0.0.1';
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

  // Core application services
  const vault = new EncryptedVaultStore(dataDir);
  const workspaceService = new WorkspaceService(vault);

  const getActiveSnapshot = () => workspaceService.getActiveSnapshot();
  const getActiveProfile = () => workspaceService.getActiveProfile();
  const getPlugins = () => workspaceService.getPlugins();
  const getScrapeConfig = () => workspaceService.getScrapeConfig();
  const getScriptConfig = () => workspaceService.getScriptConfig();
  const getInterceptorConfig = () => workspaceService.getInterceptorConfig();
  const getOAuthTokens = () => workspaceService.getOAuthTokens();
  const getMockRules = () => workspaceService.getMockRules();
  const getProxyHeaderRules = () => workspaceService.getProxyHeaderRules();
  const getMatchReplaceRules = () => workspaceService.getMatchReplaceRules();
  const getBCheckScripts = () => workspaceService.getBCheckScripts();
  const getProxyMitmConfig = () => workspaceService.getProxyMitmConfig();
  const getExtensions = () => workspaceService.getExtensions();

  const scrapeLogger = new ScrapeLogger(path.join(dataDir, 'scrapes'));
  const extensionStore = new ExtensionStore(path.join(dataDir, 'extensions'));
  const ca = new LocalCertificateAuthority(path.join(dataDir, 'certs'));
  const projectDb = new ProjectDatabaseEngine(dataDir);
  if (vault.getSnapshot()) extensionStore.syncAll(getExtensions());

  const proxyServer = new MiddlemanProxyServer(
    () => vault.getSnapshot() && getActiveProfile(),
    getPlugins,
    getOAuthTokens,
    getMockRules,
    getProxyHeaderRules,
    {
      ca,
      getMatchReplaceRules,
      getMitmConfig: getProxyMitmConfig,
    },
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

  const recorder = new SessionVideoRecorder(path.join(dataDir, 'recordings'));
  const loadTester = new LoadTestRunner(localOrigin);
  const fuzzRunner = new ApiFuzzRunner(localOrigin);

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const wssEcho = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();

  function broadcastWs(message: { type: string; payload: unknown }) {
    if (clients.size === 0) return;
    if (!vault.getSnapshot() && message.type !== 'state-sync') return;
    const serialized = JSON.stringify(message);
    for (const client of clients) {
      if (client.readyState === client.OPEN) {
        client.send(serialized);
      }
    }
  }

  const getStatePayload = () => workspaceService.buildStatePayload(proxyPort, chromium);

  const getBootstrapPayload = () =>
    workspaceService.buildBootstrapPayload({
      proxyPort,
      chromium,
      scrapeLogger,
      loadTester,
      fuzzRunner,
      networkBuffer,
      consoleBuffer,
      wsFramesBuffer,
      wsConnectionsMap,
    });

  const syncAllRuntimePolicies = (snapshot?: ReturnType<typeof getActiveSnapshot>) =>
    workspaceService.syncAllRuntimePolicies({ chromium, extensionStore }, snapshot);

  // Domain event wiring (Proxy + Chromium + Load Tester + Fuzzer -> WS & ScrapeLogger)
  const { pushConsole } = wireWorkbenchEvents({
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
  });

  // WebSocket Transport Setup
  httpServer.on('upgrade', (request, socket, head) => {
    const pathname = (request.url || '/').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
    } else if (pathname === '/ws-echo') {
      wssEcho.handleUpgrade(request, socket, head, (ws) => wssEcho.emit('connection', ws, request));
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
        ws.send(JSON.stringify({ echo: data.toString('utf8'), serverTs: new Date().toISOString() }));
      }
    });
  });

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'init', payload: getBootstrapPayload() }));
    if (vault.getSnapshot()) void chromium.captureSingleFrameFallback();

    ws.on('message', async (raw) => {
      if (!vault.getSnapshot()) return;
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
    workspaceService,
    chromium,
    scrapeLogger,
    extensionStore,
    recorder,
    loadTester,
    fuzzRunner,
    ca,
    projectDb,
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
    getMatchReplaceRules,
    getBCheckScripts,
    getProxyMitmConfig,
    getExtensions,
    getStatePayload,
    getBootstrapPayload,
    disconnectProxyClients: () => proxyServer.disconnectClients(),
    syncAllRuntimePolicies,
    broadcastWs,
  };

  // Register built-in QA Sandbox Target Pages and modular domain API routers
  registerSandboxRoutes(app);
  registerBrowserRoutes(app, workbenchContext);
  registerScrapeRoutes(app, workbenchContext);
  registerProxyPolicyRoutes(app, workbenchContext);
  registerSecurityWorkbenchRoutes(app, workbenchContext);
  registerInspectorRoutes(app, workbenchContext);
  registerAutomationRoutes(app, workbenchContext);

  // Express JSON error fallback for HttpError, malformed JSON bodies, or unhandled errors
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    res.status(resolveErrorStatus(err, 500)).json({
      error: resolveErrorMessage(err, 'Unexpected server error'),
    });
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
    projectDb.close();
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

  // A locked vault has no active profile. Launch it only after successful unlock.
  if (vault.getSnapshot()) {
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
  }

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

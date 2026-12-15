import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type {
  BrowserProfile,
  ChromiumExtension,
  ConsoleLogEntry,
  InterceptedRequest,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScriptMonitorConfig,
  VaultStateSummary,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from '../src/shared/types';
import type { ChromiumEngine } from './chromium';
import type { ExtensionStore } from './extensions';
import type { ApiFuzzRunner } from './fuzzer';
import type { LoadTestRunner } from './loadTester';
import type { SessionVideoRecorder } from './recorder';
import type { ScrapeLogger } from './scraper';
import type { EncryptedVaultStore } from './vault';

export interface StatePayload {
  vault: VaultStateSummary;
  proxyPort: number;
  browser: ReturnType<ChromiumEngine['getStatus']>;
  workspace: WorkspaceSnapshot | null;
  pendingIntercepts: InterceptedRequest[];
}

export interface WorkbenchContext {
  vault: EncryptedVaultStore;
  chromium: ChromiumEngine;
  scrapeLogger: ScrapeLogger;
  extensionStore: ExtensionStore;
  recorder: SessionVideoRecorder;
  loadTester: LoadTestRunner;
  fuzzRunner: ApiFuzzRunner;
  proxyPort: number;
  networkBuffer: NetworkLogEntry[];
  consoleBuffer: ConsoleLogEntry[];
  wsFramesBuffer: WebSocketFrameEntry[];
  wsConnectionsMap: Map<string, WebSocketConnectionInfo>;
  getActiveSnapshot: () => WorkspaceSnapshot;
  getActiveProfile: () => BrowserProfile;
  getPlugins: () => PluginDefinition[];
  getScrapeConfig: () => ScrapeConfig;
  getScriptConfig: () => ScriptMonitorConfig;
  getInterceptorConfig: () => RequestInterceptorConfig;
  getOAuthTokens: () => OAuthTokenEntry[];
  getMockRules: () => MockRule[];
  getProxyHeaderRules: () => ProxyHeaderRule[];
  getExtensions: () => ChromiumExtension[];
  getStatePayload: () => StatePayload;
  broadcastWs: (message: { type: string; payload: unknown }) => void;
}

/**
 * Wraps async Express 4 route handlers so any unhandled rejection is forwarded
 * to Express error middleware instead of hanging the request or crashing Node.
 */
export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void> | void,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch((err) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Internal server error' });
    });
  };
}
